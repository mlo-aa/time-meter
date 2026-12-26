//! Tests for what Maria adds: authorized operator and capped fee.

use ed25519_dalek::SigningKey;
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal,
};

use crate::{fee_of, Commitment, Contract, ContractClient, MAX_FEE_BPS};

struct Setup<'a> {
    env: Env,
    key: SigningKey,
    channel: Address,
    client: ContractClient<'a>,
    token: TokenClient<'a>,
    asset: StellarAssetClient<'a>,
    funder: Address,
    to: Address,
    operator: Address,
    platform: Address,
}

const DEPOSIT: i128 = 200_000_000;

fn setup<'a>(fee_bps: u32) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let key = SigningKey::from_bytes(&[9u8; 32]);
    let pubkey = BytesN::from_array(&env, &key.verifying_key().to_bytes());
    let (funder, to, operator, platform) =
        (Address::generate(&env), Address::generate(&env), Address::generate(&env), Address::generate(&env));
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = TokenClient::new(&env, &sac.address());
    let asset = StellarAssetClient::new(&env, &sac.address());
    asset.mint(&funder, &DEPOSIT);
    let channel = env.register(
        Contract,
        (sac.address(), funder.clone(), pubkey, to.clone(), DEPOSIT, 100u32, operator.clone(), fee_bps, platform.clone()),
    );
    let client = ContractClient::new(&env, &channel);
    Setup { env, key, channel, client, token, asset, funder, to, operator, platform }
}

impl Setup<'_> {
    fn sign(&self, amount: i128) -> BytesN<64> {
        Commitment::new(self.channel.clone(), amount).sign(&self.key)
    }
    /// Everything that left the channel plus what remains adds up to the deposit.
    fn assert_balanced(&self) {
        let t = &self.token;
        assert_eq!(
            t.balance(&self.funder) + t.balance(&self.to) + t.balance(&self.platform) + t.balance(&self.channel),
            DEPOSIT
        );
    }
}

#[test]
fn fee_is_capped() {
    assert_eq!(setup(MAX_FEE_BPS).client.fee_bps(), 1_000);
}

#[test]
#[should_panic(expected = "Error(Contract, #5)")]
fn fee_above_cap_cannot_open() {
    setup(MAX_FEE_BPS + 1);
}

#[test]
fn close_splits_and_refunds_the_rest() {
    let s = setup(250);
    s.client.close(&33_333_333, &s.sign(33_333_333));
    assert_eq!(s.token.balance(&s.platform), 833_333); // floor(33_333_333 * 2,5 %)
    assert_eq!(s.token.balance(&s.to), 32_500_000);
    assert_eq!(s.token.balance(&s.funder), DEPOSIT - 33_333_333);
    s.assert_balanced();
}

#[test]
fn partial_settles_add_up_to_the_fee_on_the_total() {
    let s = setup(333);
    for amount in [1, 2, 31, 299, 3_333_333, 6_666_666, 10_000_000] {
        s.client.operator_settle(&amount, &s.sign(amount));
        assert_eq!(s.token.balance(&s.platform), fee_of(amount, 333));
        assert_eq!(s.client.withdrawn(), amount);
        s.assert_balanced();
    }
    // Repeating or using an older one does not charge twice.
    s.client.operator_settle(&10_000_000, &s.sign(10_000_000));
    s.client.operator_close(&2, &s.sign(2));
    assert_eq!(s.token.balance(&s.platform), fee_of(10_000_000, 333));
    assert_eq!(s.token.balance(&s.to), 10_000_000 - fee_of(10_000_000, 333));
    s.assert_balanced();
}

#[test]
fn tiny_amounts_pay_no_fee() {
    let s = setup(1_000);
    s.client.close(&9, &s.sign(9));
    assert_eq!(s.token.balance(&s.platform), 0);
    assert_eq!(s.token.balance(&s.to), 9);
    s.assert_balanced();
}

#[test]
fn fee_math_is_an_exact_floor_without_overflow() {
    for amount in [0i128, 1, 9_999, 10_000, 10_001, 123_456_789] {
        for bps in [0u32, 1, 250, 999, 1_000] {
            assert_eq!(fee_of(amount, bps), amount * bps as i128 / 10_000);
        }
    }
    assert!(fee_of(i128::MAX, 1_000) > 0);
}

#[test]
fn operator_closes_with_zero_and_everything_returns() {
    let s = setup(500);
    s.client.operator_close(&0, &s.sign(0));
    assert_eq!(s.token.balance(&s.funder), DEPOSIT);
    assert_eq!(s.token.balance(&s.platform), 0);
}

#[test]
fn refund_never_charges_a_fee() {
    let s = setup(1_000);
    s.client.close_start();
    s.env.ledger().with_mut(|l| l.sequence_number += 100);
    s.client.refund();
    assert_eq!(s.token.balance(&s.funder), DEPOSIT);
    assert_eq!(s.token.balance(&s.platform), 0);
}

#[test]
fn undeliverable_fee_goes_to_the_recipient_and_close_succeeds() {
    let s = setup(1_000);
    s.asset.set_authorized(&s.platform, &false);
    s.client.operator_close(&1_000_000, &s.sign(1_000_000));
    assert_eq!(s.token.balance(&s.to), 1_000_000);
    assert_eq!(s.token.balance(&s.platform), 0);
    s.assert_balanced();
}

#[test]
fn nobody_else_can_close_or_settle() {
    let s = setup(100);
    let sig = s.sign(1_000);
    s.env.set_auths(&[]);
    assert!(s.client.try_close(&1_000, &sig).is_err());
    assert!(s.client.try_settle(&1_000, &sig).is_err());
    assert!(s.client.try_operator_close(&1_000, &sig).is_err());
    assert!(s.client.try_operator_settle(&1_000, &sig).is_err());

    // Not the payer (who could close with the 0 signature), not the operator through the recipient's door,
    // and not the recipient through the operator's.
    let zero = s.sign(0);
    for (who, function, amount, signature) in [
        (&s.funder, "close", 0i128, &zero),
        (&s.funder, "operator_close", 0, &zero),
        (&s.operator, "close", 1_000, &sig),
        (&s.to, "operator_close", 1_000, &sig),
    ] {
        let auth = [MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &s.channel,
                fn_name: function,
                args: (amount, signature.clone()).into_val(&s.env),
                sub_invokes: &[],
            },
        }];
        let client = s.client.mock_auths(&auth);
        let failed = if function == "close" {
            client.try_close(&amount, signature).is_err()
        } else {
            client.try_operator_close(&amount, signature).is_err()
        };
        assert!(failed, "{function} should not have passed");
    }
    assert_eq!(s.token.balance(&s.channel), DEPOSIT);

    // Control: the same way of authorizing, by the right party, does pass.
    let auth = [MockAuth {
        address: &s.operator,
        invoke: &MockAuthInvoke {
            contract: &s.channel,
            fn_name: "operator_close",
            args: (1_000i128, sig.clone()).into_val(&s.env),
            sub_invokes: &[],
        },
    }];
    assert!(s.client.mock_auths(&auth).try_operator_close(&1_000, &sig).is_ok());
    assert_eq!(s.token.balance(&s.to), 990);
}

#[test]
fn operator_cannot_raise_the_amount() {
    let s = setup(100);
    let signed_for_less = s.sign(1_000);
    assert!(s.client.try_operator_close(&2_000, &signed_for_less).is_err());
    assert_eq!(s.token.balance(&s.channel), DEPOSIT);
}

#[test]
fn more_than_the_balance_reverts_entirely() {
    let s = setup(1_000);
    assert!(s.client.try_operator_close(&(DEPOSIT + 1), &s.sign(DEPOSIT + 1)).is_err());
    assert_eq!(s.token.balance(&s.platform), 0);
    assert_eq!(s.client.withdrawn(), 0);
}
