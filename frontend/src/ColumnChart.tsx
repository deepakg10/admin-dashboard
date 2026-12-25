import { useState } from 'react'
import type { Point } from './api'
import { formatDay, niceMax } from './text'

const WIDTH = 560
const LEFT = 32
const TOP = 10
const BASE = 170
const HEIGHT = 200

interface Props {
  title: string
  points: Point[]
  unit: [one: string, many: string]
  period?: string
}

export function ColumnChart({ title, points, unit, period = '' }: Props) {
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...points.map((p) => p.count)))
  const band = (WIDTH - LEFT) / points.length
  const width = Math.min(24, band - 3)
  const y = (n: number) => BASE - (n / max) * (BASE - TOP)
  const shown = active === null ? null : points[active]!
  const last = points.length - 1

  return (
    <section className="chart">
      <h2>{title}</h2>
      <div className="plot" onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${title}. The table below has the same numbers.`}>
          {[0, max / 2, max].map((tick) => (
            <g key={tick}>
              <line className={tick ? 'grid' : 'axis'} x1={LEFT} x2={WIDTH} y1={y(tick)} y2={y(tick)} />
              <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end">{tick}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = LEFT + i * band + (band - width) / 2
            const h = BASE - y(p.count)
            const r = Math.min(4, h, width / 2)
            return (
              <g key={p.day}>
                {h > 0 && (
                  <path
                    className={active === i ? 'mark active' : 'mark'}
                    d={`M${x} ${BASE}V${BASE - h + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${BASE}z`}
                  />
                )}
                <rect className="hit" x={LEFT + i * band} y="0" width={band} height={BASE} onMouseEnter={() => setActive(i)} />
              </g>
            )
          })}
          {[0, Math.floor(last / 2), last].map((i, n) => (
            <text key={i} x={[LEFT, LEFT + (i + 0.5) * band, WIDTH][n]} y={HEIGHT - 8} textAnchor={(['start', 'middle', 'end'] as const)[n]}>
              {formatDay(points[i]!.day)}
            </text>
          ))}
        </svg>
        {shown && (
          <div className="tooltip" style={{ left: `clamp(70px, ${((LEFT + (active! + 0.5) * band) / WIDTH) * 100}%, calc(100% - 70px))` }}>
            <strong>{period}{formatDay(shown.day)}</strong> {shown.count} {shown.count === 1 ? unit[0] : unit[1]}
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <tbody>{points.map((p) => <tr key={p.day}><th scope="row">{period}{formatDay(p.day)}</th><td>{p.count}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
