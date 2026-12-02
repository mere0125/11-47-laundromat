import * as T from './vendor/three.module.min.js';

export function fitWearable(id,rig,humanoid) {
  if(!['window','attendant','student','bluecoat','reader','courier','nightshift','dj','photographer'].includes(id))return null;
  const meshes=[];
  rig.traverse(object=>{if(object.isSkinnedMesh)meshes.push(object);});
  const devices=[];
  let group;
  const ray=new T.Raycaster();
  const shell=new T.MeshStandardMaterial({color:'#28343c',metalness:.55,roughness:.46});
  const inset=new T.MeshStandardMaterial({color:'#61777b',metalness:.38,roughness:.44});
  const signal=new T.MeshBasicMaterial({color:id==='attendant'?'#d9a564':'#8ecdc5'});
  const glass=new T.MeshPhysicalMaterial({color:'#568a89',roughness:.24,metalness:.18,transparent:true,opacity:.53,depthWrite:false});
  const lining=new T.MeshStandardMaterial({color:id==='courier'?'#555d37':'#323035',roughness:.92});
  const place=(joint,offset,outward)=>{
    const bone=humanoid.getNormalizedBoneNode(joint);
    if(!bone)return false;
    const point=bone.getWorldPosition(new T.Vector3()).add(new T.Vector3(...offset));
    const normal=new T.Vector3(...outward);
    ray.set(point.clone().addScaledVector(normal,.36),normal.clone().negate());
    ray.far=.56;
    const hit=ray.intersectObjects(meshes,false)[0];
    if(!hit)return false;
    group=new T.Group();
    devices.push(group);
    group.position.copy(bone.worldToLocal(hit.point.addScaledVector(normal,.001)));
    group.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal);
    bone.add(group);
    return true;
  };
  const part=(size,position,material)=>{
    const mesh=new T.Mesh(new T.BoxGeometry(...size),material);
    mesh.position.set(...position);
    group.add(mesh);
    return mesh;
  };
  const housing=(size,position,material,corner=.006)=>{
    const [width,height,depth]=size,w=width/2,h=height/2;
    const shape=new T.Shape();
    shape.moveTo(-w+corner,-h);
    shape.lineTo(w-corner,-h);shape.quadraticCurveTo(w,-h,w,-h+corner);
    shape.lineTo(w,h-corner);shape.quadraticCurveTo(w,h,w-corner,h);
    shape.lineTo(-w+corner,h);shape.quadraticCurveTo(-w,h,-w,h-corner);
    shape.lineTo(-w,-h+corner);shape.quadraticCurveTo(-w,-h,-w+corner,-h);
    const mesh=new T.Mesh(new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:5}),material);
    mesh.position.set(...position);group.add(mesh);
    return mesh;
  };
  if(id==='attendant'&&place('upperChest',[-.12,-.02,0],[0,0,1])){
    housing([.070,.102,.026],[0,0,.010],shell);
    housing([.052,.035,.002],[0,.016,.036],inset);
    part([.037,.005,.002],[0,.016,.039],signal);
    part([.006,.029,.009],[.019,.052,.004],shell);
  }
  if(id==='reader'&&place('upperChest',[.098,-.056,0],[0,0,1])){
    part([.057,.031,.005],[0,0,.003],shell);
    part([.032,.016,.002],[-.003,0,.006],inset);
    part([.008,.003,.002],[.017,0,.006],signal);
  }
  if(id==='window'&&place('head',[0,.043,-.016],[1,0,0])){
    part([.019,.036,.012],[0,0,.006],shell).rotation.z=.20;
    part([.011,.017,.003],[0,.002,.013],inset);
    part([.005,.003,.003],[0,-.002,.015],signal);
  }
  if(id==='student'&&place('head',[0,.060,-.013],[-1,0,0])){
    part([.045,.064,.020],[0,0,.010],shell).rotation.z=-.12;
    part([.034,.050,.004],[0,0,.020],inset).rotation.z=-.12;
    part([.018,.004,.003],[.001,-.013,.023],signal);
  }
  if(id==='bluecoat'&&place('head',[.042,.089,0],[0,0,1])){
    housing([.050,.029,.005],[.002,.006,.009],glass,.008).rotation.z=-.09;
    housing([.042,.008,.007],[.005,.027,.005],shell,.004).rotation.z=-.09;
    part([.009,.003,.002],[.022,.026,.013],signal);
  }
  if(id==='bluecoat'&&place('upperChest',[-.146,-.044,0],[0,0,1])){
    part([.010,.085,.004],[0,0,.002],inset).rotation.z=.29;
    part([.004,.057,.002],[0,.008,.005],signal).rotation.z=.29;
  }
  if(id==='courier'&&place('chest',[0,-.056,0],[0,0,-1])){
    housing([.245,.288,.074],[0,-.028,.020],lining,.035);
    housing([.212,.087,.019],[-.006,-.046,.093],shell,.016);
    part([.166,.013,.003],[-.007,-.075,.114],signal);
    housing([.031,.058,.006],[.071,.040,.098],inset);
  }
  if(id==='nightshift'&&place('chest',[-.102,-.109,0],[0,0,1])){
    housing([.068,.107,.022],[0,0,.010],shell);
    housing([.041,.037,.004],[0,.018,.032],glass);
    part([.042,.007,.002],[0,-.020,.035],signal);
  }
  if(id==='photographer'&&place('chest',[-.043,-.166,0],[0,0,1])){
    housing([.110,.071,.025],[0,0,.005],shell,.012);
    const lens=new T.Mesh(new T.CylinderGeometry(.027,.025,.025,24),inset);
    lens.rotation.x=Math.PI/2;
    lens.position.set(-.014,.003,.041);
    group.add(lens);
    const filter=new T.Mesh(new T.CircleGeometry(.022,24),glass);
    filter.position.set(-.014,.003,.054);
    group.add(filter);
    part([.012,.004,.002],[.036,.021,.031],signal);
  }
  if(id==='dj'){
    for(const side of [-1,1]){
      if(!place('head',[0,.066,-.007],[side,0,0]))continue;
      const caseMesh=housing([.055,.071,.021],[0,0,.002],shell,.017);
      caseMesh.rotation.z=side*.15;
      housing([.030,.037,.007],[.003,-.005,.024],inset,.012);
      part([.023,.004,.002],[.001,-.009,.032],signal);
    }
  }
  return {
    dispose(){
      for(const device of devices){
        device.removeFromParent();
        for(const mesh of device.children)mesh.geometry.dispose();
      }
      for(const material of [shell,inset,signal,glass,lining])material.dispose();
    }
  };
}
