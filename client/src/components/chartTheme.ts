// Validated (dataviz validator, dark surface #121514): lightness band, chroma, contrast pass.
// Income/expense pair sits in the CVD 6–8 floor band, so charts using both always carry a legend.
export const SERIES = {
  income: '#22b366',
  expense: '#d97f17',
  net: '#8f6cf2',
};
export const GRID = '#1d2321';
export const TICK = { fill: '#7d8783', fontSize: 11 };
export const tooltipStyle = {
  contentStyle: { background: '#161a19', border: '1px solid #2a312e', borderRadius: 8, color: '#e8ecea', fontSize: 12 },
  labelStyle: { color: '#9aa39f', marginBottom: 4 },
  itemStyle: { color: '#e8ecea' },
  cursor: { stroke: '#3a433f', strokeDasharray: '3 3' },
};
