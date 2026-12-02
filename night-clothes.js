import * as T from './vendor/three.module.min.js';

// Each row describes a band on the jacket: height, left edge and right edge.
// The cut follows the model's own skin weights so the cloth bends with it.
const uniforms={
  attendant:[
    {color:'#344e49',trim:'#c0a76b',cut:'apron',rows:[[.048,-.103,.104],[-.065,-.149,.149],[-.19,-.164,.165],[-.32,-.149,.155]]},
    {color:'#3f5451',trim:'#b0a77e',cut:'strap',rows:[[.16,-.106,-.08],[.085,-.082,-.053],[.055,-.084,-.057]]},
    {color:'#3f5451',trim:'#b0a77e',cut:'strap',rows:[[.16,.084,.11],[.084,.055,.085],[.055,.06,.087]]}
  ],
  window:[{color:'#343b3e',trim:'#c0a989',cut:'strap',rows:[[.099,.073,.106],[-.015,.031,.065],[-.126,-.029,.014],[-.233,-.098,-.057],[-.282,-.12,-.08]]}],
  mere:[{color:'#435c55',trim:'#97b7a9',cut:'pack',direction:-1,rows:[[-.012,-.073,.065],[-.059,-.092,.084],[-.155,-.095,.083],[-.197,-.07,.073]]}],
  student:[{color:'#4c3a50',trim:'#d6b8d2',cut:'strap',rows:[[.107,-.085,-.05],[.018,-.033,.004],[-.103,.035,.079],[-.207,.086,.137]]}],
  reader:[{color:'#3d474b',trim:'#9db6ad',cut:'tab',rows:[[-.033,-.112,-.021],[-.08,-.108,-.018],[-.11,-.104,-.025]]}],
  scarf:[{color:'#4a4140',trim:'#d1a28a',cut:'tab',direction:-1,rows:[[.033,-.109,.11],[-.033,-.13,.13],[-.081,-.143,.139]]}],
  sleeping:[{color:'#4c5257',trim:'#b4adc0',cut:'tab',rows:[[-.175,-.126,-.065],[-.262,-.135,-.066]]}],
  raincoat:[{color:'#3b494d',trim:'#b7c8bb',cut:'strap',rows:[[.094,.068,.105],[-.048,.024,.062],[-.184,-.04,.003],[-.267,-.078,-.032]]}],
  bluecoat:[{color:'#2f414f',trim:'#a2c8cb',cut:'pack',direction:-1,rows:[[.042,-.105,.103],[-.036,-.139,.137],[-.177,-.125,.118],[-.225,-.088,.082]]}],
  courier:[
    {color:'#374d45',trim:'#d4d18e',cut:'strap',rows:[[.04,.061,.09],[-.057,.038,.071],[-.17,-.038,.016],[-.247,-.071,-.033]]},
    {color:'#496056',trim:'#d4dc93',cut:'pack',direction:-1,rows:[[.084,-.104,.104],[-.017,-.149,.149],[-.162,-.148,.147],[-.239,-.09,.105]]}
  ],
  nightshift:[{color:'#57506d',trim:'#cfb3df',cut:'apron',rows:[[.031,-.076,.068],[-.054,-.105,.110],[-.163,-.108,.115],[-.235,-.098,.115]]}],
  vendor:[{color:'#694d38',trim:'#d0b28d',cut:'apron',rows:[[.035,-.09,.09],[-.076,-.145,.141],[-.214,-.16,.157],[-.30,-.153,.143]]}],
  hoodie:[{color:'#424a4d',trim:'#abbeaa',cut:'pack',direction:-1,rows:[[.069,-.081,.08],[-.012,-.117,.124],[-.169,-.121,.118],[-.227,-.083,.089]]}],
  dj:[{color:'#252f45',trim:'#cc9dbb',cut:'strap',rows:[[.123,.075,.099],[-.014,.039,.072],[-.132,-.029,.006],[-.236,-.119,-.079]]}],
  nurse:[{color:'#48606f',trim:'#b7dafa',cut:'tab',rows:[[-.034,.043,.094],[-.124,.042,.097],[-.167,.044,.098]]}],
  mechanic:[{color:'#4b4740',trim:'#c0b882',cut:'apron',rows:[[.049,-.072,.089],[-.033,-.117,.139],[-.194,-.14,.14],[-.268,-.133,.121]]}],
  photographer:[{color:'#3a414a',trim:'#b2aac7',cut:'strap',rows:[[.095,.064,.092],[-.025,.04,.073],[-.142,-.017,.024],[-.237,-.086,-.045]]}]
};

function makeClothMap(piece){
  const canvas=document.createElement('canvas');
  canvas.width=192;canvas.height=256;
  const ctx=canvas.getContext('2d');
  const {width:w,height:h}=canvas;
  ctx.fillStyle=piece.color;ctx.fillRect(0,0,w,h);
  for(let i=0;i<w;i+=3){
    ctx.fillStyle=i%2?'#f3f4ec09':'#141b2217';
    ctx.fillRect(i,0,1,h);
  }
  for(let y=3;y<h;y+=3){
    ctx.fillStyle=y%2?'#080d0d27':'#e9e8da08';ctx.fillRect(0,y,w,1);
  }
  ctx.strokeStyle='#10181999';ctx.lineWidth=6;
  ctx.strokeRect(6,6,w-12,h-12);
  ctx.lineWidth=2;ctx.strokeStyle=piece.trim;ctx.setLineDash([2,4]);
  ctx.strokeRect(11,10,w-22,h-20);
  ctx.setLineDash([]);
  if(piece.cut==='apron'||piece.cut==='pack'){
    ctx.fillStyle='#070f155c';
    ctx.fillRect(22,119,w-44,86);
    ctx.strokeStyle='#b7bbb34d';ctx.strokeRect(23,120,w-46,84);
    ctx.fillStyle=piece.trim;
    ctx.fillRect(26,124,w-53,4);
    ctx.fillRect(w-49,129,10,16);
    ctx.fillStyle='#1019219a';ctx.fillRect(24,211,w-48,15);
    ctx.fillStyle=piece.trim;ctx.fillRect(w-62,216,26,3);
  }else{
    ctx.fillStyle='#1b2226b0';ctx.fillRect(9,94,w-18,34);
    ctx.strokeStyle='#d7d9d78a';ctx.strokeRect(12,95,w-24,31);
    ctx.fillStyle=piece.trim;ctx.fillRect(17,101,w-34,5);
  }
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

function garment(piece,meshes,anchor){
  const positions=[],weights=[],joints=[],uvs=[],indices=[];
  const outward=new T.Vector3(0,0,piece.direction||1);
  const ray=new T.Raycaster();
  const triangle=new T.Triangle();
  const bary=new T.Vector3();
  const sample=new T.Vector3();
  const across=6, rows=[];
  for(let i=1;i<piece.rows.length;i++){
    const top=piece.rows[i-1],bottom=piece.rows[i];
    const steps=Math.ceil((top[0]-bottom[0])/.025);
    for(let step=0;step<steps;step++){
      const blend=step/steps;
      rows.push(top.map((value,column)=>T.MathUtils.lerp(value,bottom[column],blend)));
    }
  }
  rows.push(piece.rows.at(-1));
  let source;
  for(const [i,[height,left,right]] of rows.entries()){
    for(let j=0;j<=across;j++){
      const u=j/across;
      sample.set(anchor.x+T.MathUtils.lerp(left,right,u),anchor.y+height,anchor.z);
      ray.set(sample.clone().addScaledVector(outward,.41),outward.clone().negate());
      ray.far=.61;
      const hit=ray.intersectObjects(source?[source]:meshes,false)[0];
      if(!hit)return null;
      source??=hit.object;
      const {a,b,c}=hit.face;
      source.getVertexPosition(a,triangle.a);
      source.getVertexPosition(b,triangle.b);
      source.getVertexPosition(c,triangle.c);
      const local=source.worldToLocal(hit.point.clone());
      if(!triangle.getBarycoord(local,bary))return null;
      const influence=new Map();
      const skinIndex=source.geometry.getAttribute('skinIndex');
      const skinWeight=source.geometry.getAttribute('skinWeight');
      for(const [vertex,fraction] of [[a,bary.x],[b,bary.y],[c,bary.z]]){
        for(let k=0;k<4;k++){
          const index=skinIndex.getComponent(vertex,k);
          const weight=Math.max(0,skinWeight.getComponent(vertex,k)*fraction);
          influence.set(index,(influence.get(index)||0)+weight);
        }
      }
      const greatest=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const total=greatest.reduce((sum,item)=>sum+item[1],0)||1;
      for(let k=0;k<4;k++){
        joints.push(greatest[k]?.[0]||0);
        weights.push((greatest[k]?.[1]||0)/total);
      }
      positions.push(...source.worldToLocal(hit.point.addScaledVector(outward,.006)).toArray());
      uvs.push(u,1-i/(rows.length-1));
      if(i&&j){
        const q=i*(across+1)+j;
        const a=q-across-2,b=q-across-1,c=q-1;
        indices.push(...(outward.z>0?[a,c,b,b,c,q]:[a,b,c,b,q,c]));
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  geometry.computeVertexNormals();
  const map=makeClothMap(piece);
  const material=new T.MeshStandardMaterial({map,roughness:.94,metalness:.04,side:T.DoubleSide});
  const cloth=new T.SkinnedMesh(geometry,material);
  cloth.position.copy(source.position);
  cloth.quaternion.copy(source.quaternion);
  cloth.scale.copy(source.scale);
  cloth.frustumCulled=false;
  source.parent.add(cloth);
  cloth.bindMode=source.bindMode;
  cloth.bind(source.skeleton,source.bindMatrix);
  cloth.updateMatrixWorld(true);
  return cloth;
}

export function fitNightClothes(role,rig,humanoid){
  const joint=humanoid.getNormalizedBoneNode('upperChest')||humanoid.getNormalizedBoneNode('chest');
  if(!uniforms[role]||!joint)return null;
  const meshes=[];
  rig.traverse(object=>{if(object.isSkinnedMesh&&/body/i.test(object.material.name))meshes.push(object);});
  const anchor=joint.getWorldPosition(new T.Vector3());
  const clothes=uniforms[role].map(piece=>garment(piece,meshes,anchor)).filter(Boolean);
  return {
    count:clothes.length,
    dispose(){
      for(const cloth of clothes){
        cloth.removeFromParent();
        cloth.geometry.dispose();
        cloth.material.map.dispose();
        cloth.material.dispose();
      }
    }
  };
}
