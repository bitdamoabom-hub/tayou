// "tayou" with the dot in the t: docs/brand/logo-t-dot/logo-light.svg, coloured by the theme (.wordmark in globals.css).
export default function Wordmark() {
  return (
    <svg className="wordmark" viewBox="0 -44 683 224" role="img" aria-label="tayou">
      <path d="M37 -44V64A47 47 0 0 0 84 111H104M0 17H104" />
      <g transform="translate(9 0)">
        <circle cx="174" cy="64" r="47" />
        <path d="M221 0V128M273 0V64A47 47 0 0 0 367 64V0M367 0V122A41 41 0 0 1 326 163H284M563 0V64A47 47 0 0 0 657 64V0M657 0V128" />
        <circle cx="464" cy="64" r="47" />
      </g>
      <circle className="dot" cx="84" cy="64" r="21" />
    </svg>
  );
}
