import { memo } from 'react'
import type { Holder } from '../shared'

// Positions follow the edge of the button, starting near its widest point.
const spots = [[55, 46], [35, 42], [75, 41], [15, 31], [92, 26]]
const shirts = ['#55aaff', '#ffbb33', '#45c999', '#b59aff', '#f77aa0', '#ff8849']
const skin = ['#ffc398', '#b97450', '#875139', '#ffdbad', '#da966b']

type Props = { holders?: Holder[]; yourSlot?: number }

export const Crowd = memo(function Crowd({ holders = [], yourSlot }: Props) {
  const columns = 1 + Math.floor(Math.max(0, ...holders.map(h => h.slot)) / (spots.length * 2))
  return <div className="crowd" aria-hidden="true">
    {holders.map(({ avatar, slot }) => {
      const side = slot % 2 ? 1 : -1
      const pair = Math.floor(slot / 2)
      const [top, offset] = spots[pair % spots.length]
      const column = Math.floor(pair / spots.length)
      const shirt = shirts[(avatar - 1) % shirts.length]
      const face = skin[(avatar - 1) % skin.length]
      return <svg key={avatar} viewBox="0 0 18 20" shapeRendering="crispEdges" style={{
        top: top + '%',
        left: 50 + side * offset + '%',
        width: `min(15%, (110cqw - 100%) / ${2 * columns})`,
        transform: `translate(${side * (50 + column * 86) - 50}%, -50%) scaleX(${-side})`,
      }}>
        <ellipse cx="8" cy="19" rx="8" ry="1" fill="currentColor" opacity=".15" />
        <g fill="#252332">
          <path d="M4 1h7v1h2v2h1v5h-2v1H5V9H3V7H2V3h2z"/>
          <path d="M4 9h7v1h2V9h2V8h3v5h-6v2h-1v2h2v2H8v-4H6v2H5v1h2v1H0v-2h2v-3h1v-4h1z"/>
        </g>
        <path fill={face} d="M6 4h7v4h-2v1H6V7H4V5h2zM15 9h2v3h-2z"/>
        <path fill="#241f26" d="M8 5h1v2H8zm4 0h1v2h-1zM10 8h2v1h-2z"/>
        <path fill={shirt} d="M4 10h6v1h4v-1h1v2h-5v2H4z"/>
        <path fill="#fff" opacity=".4" d="M5 10h3v1H5zm-2 7h2v1H3zm6 0h2v1H9z"/>
        {avatar % 4 < 2 && <path fill={shirt} d="M4 0h7v1h2v1h3v1H2V1h2z"/>}
        {yourSlot === slot && <path fill="currentColor" d="M4 -6h8L8 -2z" />}
      </svg>
    })}
  </div>
})
