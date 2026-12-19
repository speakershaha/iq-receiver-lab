'use strict';

const { trial, score, sweep } = require('./src/experiment');

// No input samples or SVG templates on disk. All labels and counts use synthetic results.
function figure() {
  const a = trial(519), b = trial(520), rows = score(519);
  if (a.bits !== b.bits) throw Error('Counterexample changed');
  const totals = sweep().summary;
  const s = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="552" viewBox="0 0 1120 552" role="img" aria-labelledby="title desc">',
    '<title id="title">Two deletions produce one identical RDS bitstream</title>',
    '<desc id="desc">Deleting bit 519 makes a valid group borrow a bit. Deleting bit 520 preserves the group. Reliable source offsets separate them.</desc>',
    '<g font-family="Arial,Helvetica,sans-serif" fill="#173043">'
  ];
  function rect(x,y,w,h,color,r=8) {
    s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`);
  }
  function text(x,y,label,size=18,color='#173043',weight=400,align='start') {
    s.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${align}">${label}</text>`);
  }
  const green='#006c63', orange='#a64016', muted='#476174';
  rect(0,0,1120,552,'#f0f5f7',16);
  rect(0,0,1120,96,'#112f43',16);
  rect(0,76,1120,20,'#112f43',0);
  text(32,31,'RDS   /   SYNTHETIC HARD DECISIONS',15,'#86dfd4',700);
  text(32,72,'Two deletions. One identical received sequence.',32,'#ffffff',700);
  rect(24,116,594,271,'white');
  text(44,150,'Which zero finished the group?',22,'#173043',700);
  text(44,177,'Source index',16,muted);
  for(let j=0;j<6;j++) {
    const x=214+j*65;
    text(x,177,517+j,16,muted,400,'middle');
    for(const [i,d] of [519,520].entries()) {
      const gap=d===j+517, used=(i===0?520:519)===j+517;
      const y=191+60*i;
      rect(x-25,y,50,46,gap?'#fbe6da':used?'#d5f3ec':'#eef3f6');
      text(x,y+31,gap?'×':a.source[j+517],24,gap?orange:used?green:muted,700,'middle');
    }
  }
  for(const [i,d] of [519,520].entries())text(44,221+i*60,'Drop '+d,19,'#173043',700);
  s.push('<path d="M376 163V303" stroke="#476174" stroke-width="2" stroke-dasharray="4 4"/>');
  text(44,330,'×  deleted',17,orange,700);
  text(159,330,'0  used at received index 519',17,green,700);
  text(44,362,'Dashed line marks the original group boundary.',17,muted);
  rect(638,116,458,271,'white');
  text(660,150,'After deleting bit 519',22,'#173043',700);
  text(660,179,'Bits received until confirmed relock',17,muted);
  const selected=['adaptive','indexed'].map(m=>rows.find(r=>r.mode===m));
  const max=Math.max(...selected.map(r=>r.delay));
  for(const [i,r] of selected.entries()) {
    const y=208+i*75,color=r.crossing?orange:green;
    text(660,y,i?'With source indices':'Without indices',17,color,700);
    text(1071,y,r.delay+' bits',18,color,700,'end');
    rect(660,y+10,410,15,'#e6eef1',4);
    rect(660,y+10,410*r.delay/max,15,color,4);
  }
  text(660,346,'Without indices, all four checks pass',17,muted);
  text(660,368,'on a group that crosses the gap.',17,muted);
  text(32,422,'104 deletion positions   /   '+totals.indexed.intact.toLocaleString('en-US')+' intact source groups available',19,'#173043',700);
  for(const [i,key] of ['adaptive','guard','indexed'].entries()){
    const x=24+i*362, row=totals[key];
    rect(x,438,348,92,'white');
    text(x+16,465,['Adaptive','Guarded','Indexed'][i],17,muted,700);
    text(x+16,501,row.intact+' intact',22,'#173043',700);
    text(x+330,501,row.crossing+' crossing',17,row.crossing?orange:green,700,'end');
  }
  s.push('</g></svg>');
  return s.join('\n')+'\n';
}

module.exports = figure;
