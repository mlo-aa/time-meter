// El taxi rojo de la marca: rodando en la portada, chocado en el 404 y en el taller para mainnet.
const BODY = "M62 250 L106 214 Q128 200 160 196 L234 106 Q258 76 300 73 Q400 64 500 73 Q542 76 566 106 L640 196 Q672 200 694 214 L738 250 Z";

/** El techo de un taxi de Costa Rica, con su rótulo amarillo. */
export const Coche = ({ id = "taxi" }) => (
  <>
    <defs>
      <pattern id={`${id}-trama`} width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#fff" /></pattern>
      <linearGradient id={`${id}-brillo`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity=".34" /><stop offset=".55" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
    </defs>
    <g className="rotulo-taxi">
      <path d="M355 24 Q358 14 370 14 H430 Q442 14 445 24 L458 74 H342 Z" fill="#ffc400" />
      <text x="400" y="57" textAnchor="middle" fontSize="30" fontWeight="700" letterSpacing="3" fill="#000">TAXI</text>
    </g>
    <path d={BODY} fill="#d61f26" />
    <path d="M160 196 L234 106 Q258 76 300 73 Q400 64 500 73 Q542 76 566 106 L640 196 Z" fill={`url(#${id}-brillo)`} />
    <path d={BODY} fill={`url(#${id}-trama)`} opacity=".14" />
    <path d="M200 196 L258 122 Q268 108 290 106 L388 102 V196 Z M412 102 L510 106 Q532 108 542 122 L600 196 H412 Z" fill="#0b0b0b" />
    <path d="M228 184 L280 118 H318 L262 184 Z M440 118 H470 L424 184 H398 Z" fill="#fff" opacity=".09" />
    <path d="M160 196 H640" stroke="#fff" strokeOpacity=".3" strokeWidth="2" />
    <path d="M150 190 q-34 -4 -38 16 q22 10 44 2 Z M650 190 q34 -4 38 16 q-22 10 -44 2 Z" fill="#b3141c" />
  </>
);

/** Portada: el taxi en marcha sobre la carretera. */
export const Taxi = () => (
  <div className="calle" aria-hidden="true">
    <svg viewBox="0 0 800 250" className="carro"><Coche /></svg>
    <div className="carretera" />
  </div>
);

/** 404: chocado contra un cono, con el rótulo torcido y humo. */
export const Choque = () => (
  <svg viewBox="0 0 900 340" className="choque" role="img" aria-label="A red taxi crashed into a street cone">
    <g className="humo" fill="#000" fillOpacity=".14">
      <circle cx="640" cy="150" r="16" /><circle cx="662" cy="132" r="22" /><circle cx="648" cy="112" r="13" />
    </g>
    <g transform="translate(10 48) rotate(5 400 200)"><Coche id="choque" /></g>
    <g transform="rotate(27 735 300)">
      <path d="M722 190 H748 L782 312 H688 Z" fill="#ffc400" />
      <path d="M714 219 H756 L764 248 H706 Z M699 272 H771 L776 290 H694 Z" fill="#0b0b0b" />
      <rect x="670" y="310" width="130" height="16" rx="6" fill="#0b0b0b" />
    </g>
    <path d="M655 208 l-20 -26 M678 205 l4 -34 M698 220 l28 -18" stroke="#d61f26" strokeWidth="7" strokeLinecap="round" />
    <path d="M20 328 H880" stroke="#0b0b0b" strokeWidth="6" strokeLinecap="round" />
  </svg>
);

/** Mainnet: en el taller, sobre la gata y con las intermitentes. */
export const Taller = () => (
  <svg viewBox="0 0 800 340" className="taller" role="img" aria-label="A red taxi on a garage lift">
    <g className="elevado">
      <Coche id="taller" />
      <circle className="intermitente" cx="132" cy="224" r="13" fill="#ffc400" />
      <circle className="intermitente" cx="668" cy="224" r="13" fill="#ffc400" />
      <rect x="120" y="250" width="560" height="16" rx="8" fill="#0b0b0b" />
    </g>
    <path d="M300 320 L500 268 M500 320 L300 268" stroke="#0b0b0b" strokeWidth="12" strokeLinecap="round" />
    <rect x="250" y="318" width="300" height="16" rx="8" fill="#0b0b0b" />
  </svg>
);
