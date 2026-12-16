import { useId } from 'react'

const themes = [
  ['#eee9fc', '#d8ccf6', '#b29add', '#9576cb', '#7642e8', '#d3e6ba'],
  ['#e7f2fe', '#cadff8', '#90b3dc', '#678fc4', '#4565be', '#ffe4ac'],
  ['#eaf5e6', '#cae7c9', '#8ec6a5', '#609b87', '#357669', '#ffe293'],
  ['#fff0ee', '#ffd4d0', '#eea2a3', '#cf7278', '#b83e58', '#fbe4af'],
  ['#fff1dc', '#f9d5a5', '#e7b379', '#bf8155', '#965535', '#fbbb8a'],
  ['#e2f5f6', '#bce2ef', '#89c2d7', '#579cb0', '#337795', '#ffe5af'],
]
export function CityArt({ theme = 0, hero = false }: { theme?: number; hero?: boolean }) {
  const id = useId()
  const [sky, haze, light, mid, dark, sun] = themes[theme % themes.length]
  const building = (x: number, y: number, w: number, cols: number, fill: string, windows = 3) => (
    <g key={x}>
      <rect x={x} y={y} width={w} height={260 - y} rx="3" fill={fill} />
      <path fill={dark} opacity=".13" d={`M${x + w * 0.74} ${y}h${w * 0.26}V260h-${w * 0.26}Z`} />
      {Array.from({ length: cols * windows }, (_, i) => (
        <rect
          key={i}
          x={x + 9 + ((i % cols) * (w - 14)) / cols}
          y={y + 12 + Math.floor(i / cols) * 18}
          width={((w - 14) / cols) * 0.5}
          height={8}
          rx="1"
          fill={sky}
          opacity={i % 3 === 0 ? 0.85 : 0.56}
        />
      ))}
    </g>
  )
  const spire = (x: number, y: number, width: number, bulb = false) => (
    <g key={x} transform={`translate(${x},${y}) scale(${width / 40})`}>
      <rect x="-18" y="0" height="160" width="36" fill={light} />
      <path d="M0 -63v40" stroke={dark} strokeWidth="2" />
      <path d={bulb ? 'M-17 1Q-32 -19 0 -49Q32 -19 17 1Z' : 'M-22 0L0 -49L22 0Z'} fill={dark} />
      <path d="M-21 0H21V6H-21Z" fill={mid} />
      <path d="M-6 34V18a6 6 0 0 1 12 0V34Z" fill={sky} />
    </g>
  )
  return (
    <svg
      className={hero ? 'hero-art' : 'city-art'}
      viewBox="0 0 560 280"
      preserveAspectRatio={hero ? 'xMidYMax meet' : 'xMidYMid slice'}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id}>
          <path d="M0 0H560V280H0Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        {!hero && <rect width="560" height="280" fill={sky} />}
        <circle cx="451" cy="82" r="31" fill={sun} />
        <g fill="white" opacity=".8">
          <path d="M29 96q3-13 18-12a25 25 0 0 1 46 3q19-3 22 9Z" />
          <path d="M319 54q3-9 12-10a19 19 0 0 1 35 1q14-2 17 9Z" />
        </g>
        <path d="M0 212Q77 179 158 192T305 183T560 195V280H0" fill={haze} />
        <g fill="none" stroke={mid} strokeWidth="2" strokeLinecap="round">
          <path d="M78 56q8-2 13 5 5-7 12-6M114 42q6-1 10 4 4-5 10-5M372 91q6-1 10 4 4-5 10-5" />
        </g>
        {building(56, 158, 78, 3, light)}
        {building(413, 160, 91, 4, light)}
        {theme === 1 ? (
          <g>
            {building(108, 150, 300, 12, mid, 4)}
            <path d="M179 151L256 118L333 151Z" fill={dark} />
            <path fill={light} d="M213 130v-22h86v22z" />
            <path fill={dark} d="M213 108a43 43 0 0 1 86 0Z" />
            <path stroke={dark} strokeWidth="4" d="M256 68V40" />
            {[191, 215, 239, 263, 287, 311].map((x) => (
              <rect key={x} x={x} y="151" width="10" height="69" fill={sky} />
            ))}
            {spire(370, 136, 28)}
          </g>
        ) : theme === 2 || theme === 3 ? (
          <g>
            {building(110, 178, 294, 12, mid)}
            {spire(147, 114, 38)}
            {spire(366, 114, 38)}
            {spire(203, 137, 45, true)}
            {spire(311, 137, 45, true)}
            {spire(257, 112, 65, true)}
            <path fill={sky} d="M236 221v-38q20-35 42 0v38Z" />
          </g>
        ) : (
          <g>
            {building(127, 101, 65, 3, mid, 6)}
            {building(335, 84, 66, 2, mid, 7)}
            <path fill={light} d="M345 84V71H390V84Z" />
            {building(185, 162, 152, 6, light, 3)}
            <path fill={mid} d="M174 162l28-28h118l25 28Z" />
            <rect x="231" y="112" width="61" height="123" fill={haze} />
            <path fill={dark} d="M223 115L261 70L300 115Z" />
            <path d="M261 78V46L285 53L261 60" fill={dark} stroke={dark} strokeWidth="2" />
            <circle cx="261" cy="140" r="15" fill={sky} />
            <path
              d="M261 130V140L269 144"
              fill="none"
              stroke={mid}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path d="M248 219v-29a13 13 0 0 1 26 0v29Z" fill={mid} />
          </g>
        )}
        {[41, 106, 409, 498, 521].map((x, i) => (
          <g key={x}>
            <rect x={x - 3} y="195" width="6" height="38" fill={mid} />
            <rect
              x={x - 16}
              y={i % 2 ? 174 : 159}
              width="32"
              height={i % 2 ? 39 : 55}
              rx="16"
              fill={i % 2 ? mid : sun}
            />
          </g>
        ))}
        <path d="M0 229Q112 197 263 215T560 213V280H0Z" fill={haze} />
        <path d="M0 252Q122 222 278 240T560 236V280H0Z" fill={light} opacity=".52" />
      </g>
    </svg>
  )
}
