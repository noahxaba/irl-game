// Pictogrammes originaux dessinés sur une grille de 32 unités.
const graphics={
  armory:'<path d="M2 7h3V5h3v2h17V5h3v2h2v8H19l-2 5h-6l-2 8H2l4-13H2ZM13 15l-1 3h4l1-3Z" fill-rule="evenodd"/><path stroke="white" d="M6 9v4m3-4v4m3-4v4"/>',
  auto:'<path fill-rule="evenodd" d="M3 14 7 5h18l4 9 2 2v8h-2v4h-5v-4H8v4H3v-4H1v-8Zm5-1h16l-2-5H10Zm-4 4 1 4h6l-1-3Zm24 0-6 1-1 3h6Z"/>',
  skin:'<path d="M11 3 2 9l4 9 4-2v13h14l-2-14 5 1 3-10-10-4q-3 6-9 1Z"/><path fill="white" d="M11 5q6 8 10-1l4 2-4 3-3 17h-7l2-14-4-3Z"/><path d="M13 11h6v4h-6Z"/>',
  cup:'<path d="M8 3h16v3h7q0 11-10 12l-3 3v4l6 1 1 4H7l1-4 6-1v-4l-3-3Q1 17 1 6h7ZM5 9q0 4 5 6L8 9Zm22 0h-3l-2 6q5-2 5-6Z" fill-rule="evenodd"/><path fill="white" d="m16 6 1.6 3.5 4 .3-3 2.6.9 4-3.5-2-3.5 2 .9-4-3-2.6 4-.3Z"/>',
  map:'<path d="m1 9 8-4 6 2v3L9 8l-1 16-4 2 1-14-2 1-1 17 8-4 9 4 11-5 1-15-3 5-1 8-6 2-1-4-2 2-1 3-5-2 1-11-3-3-1 16-8 4Z"/><path fill-rule="evenodd" d="M21 21Q13 12 13 9a8 8 0 1 1 16 0q0 3-8 12Zm-3-12a3 3 0 1 0 6 0 3 3 0 1 0-6 0"/>',
  bag:'<path d="M9 5Q10 0 16 0t7 5q5 1 6 11l2 11-4 3H5l-4-3L3 15Q4 6 9 5Z"/><path fill="white" d="M12 5h8q-4-5-8 0M6 17q0-12 10-10t10 10l-3-2Q21 9 16 9t-7 6Zm2 1h16v9H8Z"/><path d="M8 20h16v2H8Zm11 1h2v4h-2Z"/>',
  lock:'<path fill-rule="evenodd" d="M5 13h3V9a8 8 0 0 1 16 0v4h3v16H5Zm7 0h8V9a4 4 0 0 0-8 0Zm3 12h2v-4a2 2 0 1 0-2 0Z"/>',
  menu:'<path d="M3 5h27l-2 5H1Zm0 9h27l-2 5H1Zm0 9h27l-2 5H1Z"/>',
  gps:'<path fill-rule="evenodd" d="M16 31Q4 17 4 13a12 12 0 1 1 24 0q0 4-12 18ZM11 13a5 5 0 1 0 10 0 5 5 0 1 0-10 0Z"/>',
  full:'<path d="M2 3h11v4H6v6H2Zm17 0h11v10h-4V7h-7ZM2 19h4v6h7v4H2Zm24 0h4v10H19v-4h7Z"/>',
  market:'<path d="M1 12h30l-4 16H5ZM5 11l7-9 3 2-6 7Zm22 0-7-9-3 2 6 7Z"/><path stroke="white" stroke-width="2.4" d="m9 16 1 8m6-8v8m7-8-1 8"/>',
  parcel:'<path d="m1 9 15-7 15 7v15l-15 7-15-7Z"/><path d="m2 9 14 7 14-7M16 16v14" fill="none" stroke="white" stroke-width="2"/><path d="m7 7 15 7v5l4-2v-5L11 5Z" fill="white"/>',
  coffee:'<path fill-rule="evenodd" d="M2 9h21v2h7q3 10-9 11l-4 4H8Q2 22 2 9Zm21 5-1 5q5-1 5-5ZM1 27h27l-4 3H5ZM8 8q-5-4 2-8-2 4 1 5l-1 3Zm8 0q-5-4 2-8-2 4 1 5l-1 3Z"/>',
  bank:'<path d="M1 9 16 1l15 8v2H1ZM4 13h5v11H4Zm10 0h4v11h-4Zm9 0h5v11h-5ZM2 26h28v4H2Z"/><circle fill="white" cx="16" cy="7" r="2"/>',
  cash:'<g stroke="#101610" stroke-width="1.5" stroke-linejoin="round"><path fill="#558153" d="M1 11 10 4l21 8v9l-8 7L1 20Z"/><path fill="#d3e6a3" d="M1 11 10 4l21 8-8 7Z"/><path stroke="#b0cd85" stroke-width="1" d="m3 15 19 7m-19-4 19 7"/><path fill="#dcc487" d="m10 14 8-7 5 2-8 7v9l-5-2Z"/></g><path fill="#526332" d="m5 11 5-4 5 2-5 4Zm13 3 6-4 4 2-5 4Z"/>'
};
export type Mark=keyof typeof graphics;
export const shopMarks:Mark[]=['market','parcel','coffee','bank','armory','auto'];
export function stamp(name:Mark){
  const node=document.createElement('span');
  node.className='irl-glyph';
  node.innerHTML='<svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor">'+graphics[name]+'</svg>';
  return node;
}
