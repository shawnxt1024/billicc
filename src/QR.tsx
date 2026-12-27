export default function QR({cells,label="哔哩哔哩登录二维码"}:{cells:boolean[][],label?:string}) {
  const n = cells.length
  return <svg aria-label={label} viewBox={`-4 -4 ${n+8} ${n+8}`} shapeRendering="crispEdges">
    {cells.map((row,y)=>row.map((dark,x)=>dark && <rect key={y*n+x} x={x} y={y} width="1" height="1"/>))}
  </svg>
}


