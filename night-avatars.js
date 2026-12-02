import * as T from './vendor/three.module.min.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {clone as cloneSkeleton} from './vendor/SkeletonUtils.js';
import {VRMCore,VRMHumanoid,VRMExpression,VRMExpressionManager,VRMExpressionMorphTargetBind} from './vendor/three-vrm.module.min.js';
import {makeAvatarMotion} from './night-avatar-motion.js?v=20261201-realmotion';

const baseNames=['window','mere','attendant','student','regular'];
const cast={mere:'mere',window:'window',attendant:'attendant',sleeping:'regular',bluecoat:'attendant',student:'student',reader:'regular',scarf:'mere',raincoat:'window'};
const height={mere:1.64,window:1.60,attendant:1.74,sleeping:1.68,bluecoat:1.79,student:1.73,reader:1.65,scarf:1.71,raincoat:1.67};
const recolors={bluecoat:'#536984',reader:'#666c58',scarf:'#835545',raincoat:'#8d7a4e'};
const bones={hips:'Hips',spine:'Spine',chest:'Spine1',upperChest:'Spine2',neck:'Neck',head:'Head',jaw:'Jaw'};
for(const side of ['left','right']){
  const prefix=side==='left'?'Left':'Right';
  for(const [human,name] of Object.entries({Eye:'Eye',Shoulder:'Shoulder',UpperArm:'Arm',LowerArm:'ForeArm',Hand:'Hand',UpperLeg:'UpLeg',LowerLeg:'Leg',Foot:'Foot',Toes:'ToeBase'}))bones[side+human]=prefix+name;
  for(const [human,name] of Object.entries({Thumb:'Thumb',Index:'Index',Middle:'Middle',Ring:'Ring',Little:'Pinky'})){
    const segments=human==='Thumb'?['Metacarpal','Proximal','Distal']:['Proximal','Intermediate','Distal'];
    segments.forEach((segment,index)=>{bones[side+human+segment]=`${prefix}Hand${name}${index+1}`;});
  }
}
const poseEffects={blink:/^(eyeblink(left|right)?|blink(left|right)?)$/i,happy:/^mouthsmile(left|right)?$/i,aa:/^jawopen$/i};

function connectRig(body){
  const jointNames=new Map();
  body.traverse(node=>{
    if(node.isBone)jointNames.set(node.name.replace(/^mixamorig\d*:?/i,''),node);
  });
  const map={};
  for(const [role,name] of Object.entries(bones)){
    const node=jointNames.get(name);
    if(node)map[role]={node};
  }
  if(!map.hips||!map.head||!map.leftFoot||!map.rightFoot)throw new Error('A resident is missing its humanoid bones.');
  const humanoid=new VRMHumanoid(map,{autoUpdateHumanBones:true});
  body.add(humanoid.normalizedHumanBonesRoot);
  const expressions=new VRMExpressionManager();
  for(const [effect,pattern] of Object.entries(poseEffects)){
    const expression=new VRMExpression(effect);
    body.traverse(mesh=>{
      if(!mesh.isMesh||!mesh.morphTargetDictionary)return;
      for(const [name,index] of Object.entries(mesh.morphTargetDictionary)){
        if(pattern.test(name))expression.addBind(new VRMExpressionMorphTargetBind({primitives:[mesh],index,weight:1}));
      }
    });
    if(expression.binds.length)expressions.registerExpression(expression);
  }
  return new VRMCore({scene:body,meta:{metaVersion:'1'},humanoid,expressionManager:expressions});
}

export function makeNightAvatars(scene,people,patrons,world) {
  const motion=makeAvatarMotion(T,{world,patrons});
  const loader=new GLTFLoader();
  const models=new Map();
  const live=new Map();
  let enabled=false,loading=false,disposed=false;
  const newTint=new T.Color();

  function modelFor(person,index){
    const preferred=cast[person.id]??baseNames[index%baseNames.length];
    return models.get(preferred)||models.values().next().value;
  }
  function attachCharacter(person,index){
    const source=modelFor(person,index);
    if(!source)return;
    const body=cloneSkeleton(source);
    const materials=new Map();
    body.traverse(mesh=>{
      if(!mesh.isMesh)return;
      mesh.castShadow=true;
      mesh.receiveShadow=true;
      if(mesh.isSkinnedMesh){
        if(!mesh.boundingSphere){mesh.computeBoundingSphere();mesh.boundingSphere.radius+=.40;}
      }
      const tint=recolors[person.id];
      if(!tint)return;
      const vary=material=>{
        if(!/shirt|jacket|coat|knit|jumper|hoodie|blouse|sweater|fleece|cardigan/i.test(material.name))return material;
        if(materials.has(material))return materials.get(material);
        const copy=material.clone();
        copy.color.lerp(newTint.set(tint),.54);
        materials.set(material,copy);
        return copy;
      };
      mesh.material=Array.isArray(mesh.material)?mesh.material.map(vary):vary(mesh.material);
    });
    body.updateMatrixWorld(true);
    const measure=new T.Box3().setFromObject(body,true);
    const stature=measure.max.y-measure.min.y;
    if(!Number.isFinite(stature)||stature<=0)throw new Error('A resident model has invalid bounds.');
    body.position.y-=measure.min.y;
    body.updateMatrixWorld(true);
    const vrm=connectRig(body);
    const root=new T.Group();
    root.name=person.name;
    root.scale.setScalar((height[person.id]||1.61+(index%5)*.041)/stature);
    root.add(body);
    scene.add(root);
    try{motion.attach(person.id,vrm,root);}catch(error){root.removeFromParent();throw error;}
    live.set(person.id,{vrm,root,person,materials});
  }
  async function load(){
    if(loading||enabled||disposed)return;
    loading=true;
    try{
      const gaitRequest=loader.loadAsync(new URL('./assets/people/movements.glb',import.meta.url).href).catch(()=>null);
      const modelRequests=baseNames.map(async name=>{
        const gltf=await loader.loadAsync(new URL(`./assets/people/real-${name}.glb`,import.meta.url).href);
        if(!disposed)models.set(name,gltf.scene);
      });
      const [records,gait]=await Promise.all([Promise.allSettled(modelRequests),gaitRequest]);
      if(disposed)return;
      if(!models.size)throw new Error('No resident models could be loaded.');
      if(records.some(record=>record.status==='rejected'))console.warn('Some resident models could not be loaded.');
      if(gait)motion.setAnimationSource(gait);
      for(const [index,person] of patrons.entries()){
        if(disposed)return;
        attachCharacter(person,index);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      enabled=true;
    }finally{loading=false;}
  }
  function free(id,character){
    motion.detach(id);
    character.root.removeFromParent();
    for(const material of character.materials.values())material.dispose();
    live.delete(id);
  }
  function update(minds,time,dt){
    if(disposed)return;
    for(const [id,character] of live){
      if(minds.get(id)?.person!==character.person)free(id,character);
    }
    if(enabled){
      const late=patrons.find(person=>!live.has(person.id));
      if(late)attachCharacter(late,patrons.indexOf(late));
    }
    for(const character of live.values())character.root.visible=people.group.visible;
    if(!people.group.visible)return;
    motion.update(minds,time,dt);
    for(const [id,character] of live){
      const fallback=people.actors.get(id);
      if(fallback)fallback.actor.visible=false;
      character.vrm.update(dt);
    }
  }
  return {
    load,update,motion,actors:live,
    get ready(){return enabled;},
    get count(){return live.size;},
    dispose(){
      disposed=true;
      for(const [id,character] of live)free(id,character);
      motion.dispose();
      const resources=new Set();
      for(const model of models.values())model.traverse(mesh=>{
        if(!mesh.isMesh)return;
        resources.add(mesh.geometry);
        for(const mat of [mesh.material].flat()){
          resources.add(mat);
          for(const value of Object.values(mat))if(value?.isTexture)resources.add(value);
        }
      });
      resources.forEach(item=>item.dispose());
      models.clear();
    }
  };
}
