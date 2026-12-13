const W = 1440;
const H = 900;

export function paintCover(canvas) {
  const ctx = canvas.getContext('2d');
  let seed = 27789;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const between = (lo, hi) => lo + random() * (hi - lo);
  function polygon(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fill();
  }
  function glow(x, y, radius, stops, vertical = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, vertical);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    stops.forEach(([stop, color]) => gradient.addColorStop(stop, color));
    ctx.fillStyle = gradient;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }
  function pine(x, y, height, shade, flecks = false) {
    const half = height * between(.23, .37);
    const lean = between(-.14, .13) * height;
    const needles = [[x + lean, y - height]];
    const opposite = [];
    for (let tier = 1; tier < 8; tier += 1) {
      const level = tier / 9;
      const tip = x + lean * (1 - level);
      const tierWidth = half * level * between(.7, 1.16);
      const tierY = y - height * (1 - level);
      needles.push([tip + tierWidth, tierY + height * .08], [tip + tierWidth * .44, tierY + height * .075]);
      opposite.unshift([tip - tierWidth, tierY + height * .08], [tip - tierWidth * .44, tierY + height * .10]);
    }
    polygon([...needles, [x + height * .028, y - height * .08], [x + height * .019, y],
      [x - height * .022, y], [x - height * .036, y - height * .08], ...opposite], shade);
    if (flecks) {
      ctx.strokeStyle = '#6e9a8d34';
      ctx.lineWidth = Math.max(1, height * .008);
      ctx.beginPath();
      ctx.moveTo(x + lean * .84, y - height * .85);
      ctx.lineTo(x - half * .35, y - height * .49);
      ctx.moveTo(x + lean * .5, y - height * .48);
      ctx.lineTo(x - half * .66, y - height * .21);
      ctx.stroke();
    }
  }
  function ridge(points, top, bottom, fleck) {
    const gradient = ctx.createLinearGradient(0, 165, 0, 685);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    polygon([...points, [W, H], [0, H]], gradient);
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i];
      const [previousX, previousY] = points[i - 1];
      const [nextX, nextY] = points[i + 1];
      if (y > previousY || y > nextY) continue;
      const left = previousX + (x - previousX) * .58;
      polygon([[x,y],[x+12,y+24],[x+between(25,70),y+between(87,165)],
        [x+9,y+67],[x-12,y+80],[x-19,y+51],[left,previousY+(y-previousY)*.58]], fleck);
      polygon([[x+12,y+24],[nextX,nextY],[x+between(67,125),y+158],[x+9,y+67]], '#101d2851');
      ctx.strokeStyle = '#adc2c63b';
      ctx.lineWidth = 1;
      for (let facet = 0; facet < 8; facet++) {
        const run = between(11, 69);
        ctx.beginPath();
        ctx.moveTo(x - run*.4, y+run*.87);
        ctx.lineTo(x - run*.6 + between(-5,9), y+run*1.49);
        ctx.stroke();
      }
    }
  }

  const sky = ctx.createLinearGradient(0, 0, 0, 700);
  ['#08131e','#132735','#34505a','#776754'].forEach((color, i) => sky.addColorStop(i / 3, color));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 355; i++) {
    const x = between(0, W);
    const y = between(12, 495);
    ctx.fillStyle = `rgba(218,224,212,${between(.08,.72)*(1-y/660)})`;
    const size = between(.55, 2.15);
    ctx.fillRect(x, y, size, size);
  }
  glow(1014, 217, 159, [[0,'#eed7a551'],[.35,'#d6cf9552'],[.66,'#9cae7727'],[1,'#9cae7700']]);
  ctx.fillStyle = '#e3d6ad';
  ctx.beginPath();
  ctx.arc(1014, 217, 58, 0, 2 * Math.PI);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 170; i++) glow(between(955,1070),between(159,273),between(2,21),[[0,'#948e6e31'],[1,'#948e6e00']]);
  ctx.restore();
  for (let band = 0; band < 33; band++) {
    glow(between(150,1480),between(278,588),between(45,260),[[0,'#bdd0ba21'],[1,'#bdd0ba00']],between(.025,.12));
  }
  ridge([[0,495],[98,449],[239,356],[308,411],[378,346],[491,429],[575,309],[690,377],[813,302],
    [943,427],[1044,329],[1174,261],[1212,303],[1258,280],[1361,333],[1440,296]], '#586c76','#314850','#9baca874');
  ridge([[0,470],[133,413],[239,396],[304,425],[429,377],[501,433],[601,361],[634,335],[711,424],
    [806,461],[901,422],[991,500],[1079,432],[1174,498],[1298,423],[1377,469],[1440,444]], '#31444f','#22383e','#778a8949');

  const terrain = ctx.createLinearGradient(0, 456, 0, 900);
  terrain.addColorStop(0,'#324b4c');
  terrain.addColorStop(.62,'#203839');
  terrain.addColorStop(1,'#112123');
  polygon([[0,508],[140,465],[294,505],[483,479],[636,532],[828,528],[969,554],[1126,518],[1264,487],[1440,469],[1440,H],[0,H]],terrain);
  for (let i=0;i<2250;i++) {
    const x = between(0,W);
    const y = between(541,H);
    const colors = ['#a3ae6921','#7e9d903f','#0c1b206c','#c1b57a27'];
    ctx.fillStyle = colors[Math.floor(random()*colors.length)];
    ctx.fillRect(x,y,between(1,8)*(y/700),between(.55,2.5));
  }
  for(let row=0;row<5;row++) {
    for(let i=0;i<102;i++) {
      const x = between(-30,W+30);
      const clearing = Math.exp(-Math.pow((x-980)/365, 2));
      const y = 520 + row*21 + 50*clearing + between(-29,33);
      if (row > 1 && x > 680 && x < 1200 && random() > .11) continue;
      pine(x,y,between(10,39)+row*3,['#243e43','#243c3f','#213b3d','#1d3537','#1b3235'][row]);
    }
  }
  function road(color, width, offset) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(818+offset,571);
    ctx.bezierCurveTo(928+offset,606,790+offset,653,947+offset,722);
    ctx.bezierCurveTo(1064+offset,772,1110+offset,755,1136+offset,914);
    ctx.stroke();
  }
  road('#151e1d',22,0);
  road('#536052',13,0);
  road('#63746753',2,-5);
  function lodge(x,y,size,roof) {
    const w=size;
    const h=size*.70;
    glow(x+w*.38,y+h*.75,size*1.9,[[0,'#edae5942'],[.45,'#de893a22'],[1,'#d8913c00']],.38);
    polygon([[x-w*.6,y+h*.48],[x+w*.55,y+h*.42],[x+w*1.1,y+h*.85],[x,y+h*.92]],'#0c1b1d8f');
    polygon([[x-w*.44,y],[x+w*.50,y-.02*h],[x+w*.50,y+h*.46],[x-w*.44,y+h*.46]],'#302c26');
    polygon([[x+w*.5,y],[x+w*.73,y-h*.18],[x+w*.73,y+h*.23],[x+w*.5,y+h*.46]],'#151f24');
    polygon([[x-w*.62,y+h*.05],[x,y-h*.57],[x+w*.64,y+h*.05]],roof);
    polygon([[x,y-h*.57],[x+w*.32,y-h*.78],[x+w*.85,y-h*.17],[x+w*.64,y+h*.05]],'#21323d');
    polygon([[x-w*.62,y+h*.05],[x,y-h*.57],[x+w*.32,y-h*.78],[x+w*.33,y-h*.72],[x+.03*w,y-h*.54]],'#85948c');
    const wx=x-w*.15;
    const wy=y+h*.26;
    glow(wx,wy,w*.47,[[0,'#efb866ba'],[1,'#efb86600']]);
    ctx.fillStyle='#fdc371';
    ctx.fillRect(wx-w*.10,wy-h*.10,w*.20,h*.20);
    ctx.fillStyle='#593e24';
    ctx.fillRect(wx-w*.018,wy-h*.10,w*.036,h*.20);
    ctx.fillRect(x+w*.18,y+h*.16,w*.10,h*.30);
  }
  [[760,607,28],[831,625,40],[970,640,46],[896,663,45],[1044,689,60],[748,681,46],
    [1136,706,52],[854,725,71],[1009,771,87],[1244,783,75]].forEach(([x,y,s],i)=>lodge(x,y,s,['#455a63','#405858','#53646a'][i%3]));
  for(const [x,y] of [[832,683],[930,716],[1059,748],[1139,793],[787,741]]) {
    glow(x,y+2,58,[[0,'#ffb96386'],[.22,'#ee903f4e'],[1,'#ee903f00']],.68);
    ctx.fillStyle='#ffce85';
    ctx.fillRect(x,y-5,2,5);
    ctx.fillStyle='#33281f';
    ctx.fillRect(x,y,2,8);
  }
  for(let i=0;i<63;i++) {
    const x=between(0,W), y=between(710,940);
    if(x>690&&x<1280&&y<831) continue;
    pine(x,y,between(34,148),y>830?'#102326':'#183031',i%3===0);
  }
  pine(1385,942,319,'#0b181e',true);
  pine(1285,948,193,'#0e2024',true);
  pine(47,918,223,'#0b181d',true);
  for(let i=0;i<28;i++) glow(between(100,1470),between(550,890),between(90,290),[[0,'#94b7aa21'],[1,'#94b7aa00']],between(.033,.07));
  for(let i=0;i<155;i++) {
    const x=between(290,W),y=between(80,H);
    ctx.fillStyle=i%5===0?'#e0ac6945':'#bdc9b82f';
    ctx.fillRect(x,y,between(.7,2.6),between(.7,2.6));
  }
}
