import * as T from './vendor/three.module.min.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {clone as cloneSkeleton} from './vendor/SkeletonUtils.js';
import {VRMCore,VRMHumanoid,VRMExpression,VRMExpressionManager,VRMExpressionMorphTargetBind} from './vendor/three-vrm.module.min.js';
import {fitWearable} from './night-wearables.js?v=20261202-midnight';
import {makeAvatarMotion} from './night-avatar-motion.js?v=20261202-midnight';

const height={mere:1.64,window:1.60,attendant:1.74,sleeping:1.68,bluecoat:1.79,student:1.73,reader:1.65,scarf:1.71,raincoat:1.67};
const cast=Object.keys(height);
const visitorWardrobe=['bluecoat','reader','student','scarf','sleeping','raincoat'];
const bones={hips:['Hips','Bip01 Pelvis'],spine:['Spine','Bip01 Spine'],chest:['Spine1','Bip01 Spine1'],
  upperChest:['Spine2','Bip01 Spine2'],neck:['Neck','Bip01 Neck'],head:['Head','Bip01 Head'],jaw:['Jaw','Bip01 MJaw']};
const limbs={Eye:['Eye','Eye'],Shoulder:['Shoulder','Clavicle'],UpperArm:['Arm','UpperArm'],LowerArm:['ForeArm','Forearm'],
  Hand:['Hand','Hand'],UpperLeg:['UpLeg','Thigh'],LowerLeg:['Leg','Calf'],Foot:['Foot','Foot'],Toes:['ToeBase','Toe0']};
for(const side of ['left','right']){
  const prefix=side==='left'?'Left':'Right';
  const sideLetter=prefix[0];
  for(const [human,[mixamo,biped]] of Object.entries(limbs))bones[side+human]=[prefix+mixamo,`Bip01 ${sideLetter} ${biped}`];
  for(const [finger,[human,name]] of Object.entries({0:['Thumb','Thumb'],1:['Index','Index'],2:['Middle','Middle'],3:['Ring','Ring'],4:['Little','Pinky']})){
    const segments=human==='Thumb'?['Metacarpal','Proximal','Distal']:['Proximal','Intermediate','Distal'];
    segments.forEach((segment,index)=>{
      const suffix=index===0?'':String(index);
      bones[side+human+segment]=[`${prefix}Hand${name}${index+1}`,`Bip01 ${sideLetter} Finger${finger}${suffix}`];
    });
  }
}
const poseEffects={blink:/^(eyeblink(left|right)?|blink(left|right)?)$/i,happy:/^mouthsmile(left|right)?$/i,aa:/^jawopen$/i};

const boneKey=name=>name.replace(/^mixamorig\d*:?/i,'').replace(/[^a-z\d]/gi,'').toLowerCase();

function findRig(body){
  const jointNames=new Map();
  body.traverse(node=>{
    if(node.isBone)jointNames.set(boneKey(node.name),node);
  });
  const map={};
  for(const [role,names] of Object.entries(bones)){
    const node=names.map(name=>jointNames.get(boneKey(name))).find(Boolean);
    if(node)map[role]={node};
  }
  if(!map.hips||!map.head||!map.leftFoot||!map.rightFoot)throw new Error('A resident is missing its humanoid bones.');
  return map;
}

function alignBody(body,map){
  const left=map.leftUpperArm?.node||map.leftUpperLeg?.node;
  const right=map.rightUpperArm?.node||map.rightUpperLeg?.node;
  if(left&&right){
    const lateral=left.getWorldPosition(new T.Vector3()).sub(right.getWorldPosition(new T.Vector3()));
    const facing=Math.atan2(-lateral.z,lateral.x);
    body.rotateY(-facing);
  }
  body.updateMatrixWorld(true);
  const measure=new T.Box3().setFromObject(body,true);
  const stature=measure.max.y-measure.min.y;
  if(!Number.isFinite(stature)||stature<=0)throw new Error('A resident model has invalid bounds.');
  const feet=map.leftFoot.node.getWorldPosition(new T.Vector3()).add(map.rightFoot.node.getWorldPosition(new T.Vector3())).multiplyScalar(.5);
  body.position.sub(new T.Vector3(feet.x,measure.min.y,feet.z));
  body.updateMatrixWorld(true);
  return stature;
}

function connectRig(body,map){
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

  function modelFor(person,index){
    const slot=(index-cast.length)%visitorWardrobe.length;
    const preferred=cast.includes(person.id)?person.id:visitorWardrobe[(slot+visitorWardrobe.length)%visitorWardrobe.length];
    return models.get(preferred);
  }
  function attachCharacter(person,index){
    const source=modelFor(person,index);
    if(!source)return;
    const body=cloneSkeleton(source);
    body.traverse(mesh=>{
      if(!mesh.isMesh)return;
      mesh.castShadow=true;
      mesh.receiveShadow=true;
      if(mesh.isSkinnedMesh){
        if(!mesh.boundingSphere){mesh.computeBoundingSphere();mesh.boundingSphere.radius+=.40;}
      }
    });
    body.updateMatrixWorld(true);
    const map=findRig(body);
    const stature=alignBody(body,map);
    const rig=new T.Group();
    rig.add(body);
    rig.updateMatrixWorld(true);
    const vrm=connectRig(rig,map);
    const wearable=fitWearable(person.id,rig,vrm.humanoid);
    const root=new T.Group();
    root.name=person.name;
    root.scale.setScalar((height[person.id]||1.61+(index%5)*.041)/stature);
    root.add(rig);
    scene.add(root);
    try{motion.attach(person.id,vrm,root);}catch(error){wearable?.dispose();root.removeFromParent();throw error;}
    live.set(person.id,{vrm,root,person,wearable});
  }
  async function load(){
    if(loading||enabled||disposed)return;
    loading=true;
    try{
      const gaitRequest=loader.loadAsync(new URL('./assets/people/movements.glb',import.meta.url).href).catch(()=>null);
      const modelRequests=cast.map(async name=>{
        const gltf=await loader.loadAsync(new URL(`./assets/people/residents/${name}.glb`,import.meta.url).href);
        findRig(gltf.scene);
        if(!disposed)models.set(name,gltf.scene);
      });
      const [records,gait]=await Promise.all([Promise.allSettled(modelRequests),gaitRequest]);
      if(disposed)return;
      if(!models.size)throw new Error('No resident models could be loaded.');
      records.forEach((record,index)=>{
        if(record.status==='rejected')console.warn(`Could not load the ${cast[index]} model.`,record.reason);
      });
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
    character.wearable?.dispose();
    character.root.removeFromParent();
    live.delete(id);
  }
  function update(minds,time,dt){
    if(disposed)return;
    for(const [id,character] of live){
      if(minds.get(id)?.person!==character.person)free(id,character);
    }
    if(enabled){
      const late=patrons.find((person,index)=>!live.has(person.id)&&modelFor(person,index));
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
