import * as T from './vendor/three.module.min.js';

// Cut allowances in meters. The cuffs taper back to the original shoes and hands.
const cuts={
  mere: {trousers:.029,sleeves:.021},
  window: {trousers:.022,sleeves:.014,collar:['#8d616e','#4c3848',.042]},
  attendant: {trousers:.020,sleeves:.012,collar:['#384d4a','#273738',.045]},
  sleeping: {trousers:.012},
  bluecoat: {trousers:.025,sleeves:.023,collar:['#344f62','#253a48',.070]},
  student: {trousers:.034,sleeves:.025,collar:['#57424b','#302b3a',.052]},
  reader: {trousers:.015,sleeves:.010},
  scarf: {trousers:.018,sleeves:.013},
  raincoat: {trousers:.025},
  courier: {sleeves:.016,collar:['#536257','#303e38',.047]},
  nightshift: {trousers:.020,sleeves:.016,collar:['#4c415b','#302b3b',.057]},
  vendor: {trousers:.026},
  hoodie: {trousers:.022,sleeves:.018},
  mechanic: {trousers:.034,sleeves:.020,collar:['#424a43','#27342f',.055]},
  tailor: {sleeves:.009},
  photographer: {trousers:.027}
};

const sides=['left','right'];
const rolesFor=(side,chain)=>chain.map(role=>side+role);
const worldPosition=(map,role)=>map[role]?.node.getWorldPosition(new T.Vector3());
const eased=T.MathUtils.smoothstep;

function legCut(point,triplet,amount,center){
  const [hip,knee,ankle]=triplet;
  const height=T.MathUtils.clamp((point.y-ankle.y)/(hip.y-ankle.y),0,1);
  if(height<=.03||height>=.91)return 0;
  const weight=eased(height,.04,.22)*(1-eased(height,.66,.91));
  const low=point.y<knee.y?ankle:knee;
  const high=point.y<knee.y?knee:hip;
  center.copy(low).lerp(high,(point.y-low.y)/(high.y-low.y));
  return amount*weight;
}

function sleeveCut(point,triplet,amount,center){
  const [shoulder,elbow,wrist]=triplet;
  const upper=elbow.clone().sub(shoulder);
  const lower=wrist.clone().sub(elbow);
  const amountUpper=T.MathUtils.clamp(center.copy(point).sub(shoulder).dot(upper)/upper.lengthSq(),0,1);
  const amountLower=T.MathUtils.clamp(center.copy(point).sub(elbow).dot(lower)/lower.lengthSq(),0,1);
  const nearest=shoulder.clone().addScaledVector(upper,amountUpper);
  center.copy(elbow).addScaledVector(lower,amountLower);
  if(point.distanceToSquared(nearest)<point.distanceToSquared(center)){
    center.copy(nearest);
    return amount*(.74+.26*eased(amountUpper,0,.54));
  }
  return amount*(1-eased(amountLower,.50,.96));
}

function resizeFabric(mesh,map,cut){
  const source=mesh.geometry;
  const indices=source.getAttribute('skinIndex');
  const weights=source.getAttribute('skinWeight');
  if(!indices||!weights)return null;
  const leg=['UpperLeg','LowerLeg','Foot'];
  const arm=['UpperArm','LowerArm','Hand'];
  const chains=sides.flatMap(side=>[
    {names:rolesFor(side,leg),size:cut.trousers,section:'leg',sign:side==='left'?1:-1},
    {names:rolesFor(side,arm),size:cut.sleeves,section:'sleeve',sign:side==='left'?1:-1}
  ]).filter(chain=>chain.size).map(chain=>{
    const bones=chain.names.map(name=>map[name]?.node);
    return {...chain,points:chain.names.map(name=>worldPosition(map,name)),
      nearJoints:bones.slice(0,2).map(bone=>mesh.skeleton.bones.indexOf(bone))};
  }).filter(chain=>chain.points.every(Boolean)&&chain.nearJoints.every(index=>index>=0));
  if(!chains.length)return null;
  const result=source.clone();
  const positions=result.getAttribute('position');
  const inverse=mesh.matrixWorld.clone().invert();
  const point=new T.Vector3(),center=new T.Vector3(),offset=new T.Vector3();
  let moved=false;
  for(let i=0;i<positions.count;i++){
    let dominant,weight=.41;
    for(const chain of chains){
      let score=0;
      for(let k=0;k<4;k++){
        if(chain.nearJoints.includes(indices.getComponent(i,k)))score+=weights.getComponent(i,k);
      }
      if(score>weight){dominant=chain;weight=score;}
    }
    if(!dominant)continue;
    const {points,size,section,sign}=dominant;
    point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
    const width=section==='leg'?legCut(point,points,size,center):sleeveCut(point,points,size,center);
    if(!width)continue;
    offset.subVectors(point,center);
    if(offset.lengthSq()<.00005)continue;
    if(section==='leg')offset.y=0;
    offset.normalize().multiplyScalar(width*eased(weight,.41,.90));
    // Keep the extra volume on the outside of the trousers, away from the other leg.
    if(section==='leg'&&offset.x*sign<0)offset.x*=.23;
    point.add(offset).applyMatrix4(inverse);
    positions.setXYZ(i,point.x,point.y,point.z);
    moved=true;
  }
  if(!moved){result.dispose();return null;}
  positions.needsUpdate=true;
  const originalNormals=source.getAttribute('normal');
  result.computeVertexNormals();
  if(originalNormals){
    const normals=result.getAttribute('normal');
    for(let i=0;i<normals.count;i++){
      const original=point.fromBufferAttribute(originalNormals,i);
      const edited=center.fromBufferAttribute(normals,i);
      original.lerp(edited,.37).normalize();
      normals.setXYZ(i,original.x,original.y,original.z);
    }
    normals.needsUpdate=true;
  }
  mesh.geometry=result;
  mesh.boundingBox=null;
  mesh.boundingSphere=null;
  return result;
}

function collarFor(humanoid,spec){
  const upper=humanoid.getNormalizedBoneNode('upperChest');
  const neck=humanoid.getNormalizedBoneNode('neck');
  if(!upper||!neck)return null;
  const [outer,inner,rise]=spec;
  const style=new T.MeshPhysicalMaterial({
    color:outer,roughness:.65,metalness:.03,sheen:.38,sheenColor:'#a4a6b4',sheenRoughness:.70,side:T.DoubleSide
  });
  const facing=new T.MeshStandardMaterial({color:inner,roughness:.93,side:T.DoubleSide});
  const rest=upper.worldToLocal(neck.getWorldPosition(new T.Vector3()));
  const n=36,g=.48,vertices=[],index=[];
  for(let row=0;row<3;row++){
    for(let i=0;i<=n;i++){
      const theta=g+(Math.PI*2-g*2)*i/n;
      const front=Math.cos(theta), side=Math.sin(theta);
      const collarTop=rise*(.39+.61*(1-front)/2);
      const xRadius=row===0?.103:row===1?.080:.073;
      const zRadius=row===0?.081:row===1?.061:.055;
      vertices.push(rest.x+side*xRadius,rest.y-.027+(row===0?0:collarTop-(row===2?.003:0)),rest.z+front*zRadius+.003);
      if(i&&row){
        const q=row*(n+1)+i,j=q-n-2;
        index.push(j,q-1,j+1,j+1,q-1,q);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.addGroup(0,n*6,0);
  geometry.addGroup(n*6,n*6,1);
  geometry.computeVertexNormals();
  const collar=new T.Mesh(geometry,[style,facing]);
  collar.castShadow=true;
  upper.add(collar);
  return {dispose(){collar.removeFromParent();geometry.dispose();style.dispose();facing.dispose();}};
}

export function tailorWardrobe(role,body,map){
  const cut=cuts[role];
  if(!cut)return null;
  const geometry=[];
  body.traverse(mesh=>{
    if(!mesh.isSkinnedMesh||!/body/i.test(mesh.material.name))return;
    const tailored=resizeFabric(mesh,map,cut);
    if(tailored)geometry.push(tailored);
  });
  return {
    collar:humanoid=>cut.collar&&collarFor(humanoid,cut.collar),
    dispose(){geometry.forEach(item=>item.dispose());}
  };
}
