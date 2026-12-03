/* Poses drive the avatar's normalized human skeleton. Spatial decisions stay in agents.js. */
export function makeAvatarMotion(T, {world, patrons, safeVisualStep, safeLimbStep}) {
  const actors = new Map();
  const axisX = new T.Vector3(1, 0, 0);
  const axisY = new T.Vector3(0, 1, 0);
  const point = new T.Vector3();
  const parentRotation = new T.Quaternion();
  const inverseRotation = new T.Quaternion();
  const targetRotation = new T.Quaternion();
  const rollRotation = new T.Quaternion();
  const targetDirection = new T.Vector3();
  const rootRotation = new T.Quaternion();
  const rootPosition = new T.Vector3();
  const rootScale = new T.Vector3();
  const kneeTarget = new T.Vector3();
  const footTarget = new T.Vector3();
  const direction = new T.Vector3();
  const bend = new T.Vector3();
  const hipPosition = new T.Vector3();
  const shoulderPosition = new T.Vector3();
  const elbowTarget = new T.Vector3();
  const wristTarget = new T.Vector3();
  const fingertipTarget = new T.Vector3();
  const forearmDirection = new T.Vector3();
  let paused = false;
  const animationClips = new Map();
  const clipIdle = new T.Quaternion();
  const clipWalk = new T.Quaternion();
  const clipValue = new T.Quaternion();
  const neutralRotation = new T.Quaternion();
  const fingerAxis = new T.Vector3();
  const armBonePattern = /Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little/;
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const mix = (a, b, dt, speed = 8) => a + (b - a) * (1 - Math.exp(-dt * speed));
  const smooth = n => n * n * (3 - 2 * n);
  const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
  const profiles = ['mere','window','attendant','sleeping','bluecoat','student','reader','scarf','raincoat'];
  const fingerNames = ['Index','Middle','Ring','Little'];
  const bodyNames = ['hips','spine','chest','upperChest','neck','head','leftEye','rightEye','leftShoulder','rightShoulder'];
  const arms = ['left','right'];
  const retraction = [0,.43,.76,1];
  const names = [...bodyNames];
  for (const side of arms) {
    names.push(`${side}UpperArm`,`${side}LowerArm`,`${side}Hand`,`${side}UpperLeg`,`${side}LowerLeg`,`${side}Foot`,`${side}Toes`);
    for (const finger of fingerNames) for (const section of ['Proximal','Intermediate','Distal']) names.push(`${side}${finger}${section}`);
    for (const section of ['Metacarpal','Proximal','Distal']) names.push(`${side}Thumb${section}`);
  }
  const sourceBoneMap={pelvis:'hips',spine_01:'spine',spine_02:'chest',spine_03:'upperChest'};
  const torsoBones=Object.values(sourceBoneMap);
  const armAngles=['pitch','flex','upperSpread','forearmSpread'];
  function setAnimationSource(gltf) {
    if(!gltf?.scene||!gltf?.animations)return {clips:[],bones:0};
    gltf.scene.updateWorldMatrix(true,true);
    animationClips.clear();
    for(const clip of gltf.animations){
      if(!['Idle_Loop','Walk_Loop'].includes(clip.name))continue;
      const tracks=new Map();
      for(const track of clip.tracks){
        if(!track.name.endsWith('.quaternion'))continue;
        const sourceName=track.name.slice(0,-11),targetName=sourceBoneMap[sourceName];
        const source=gltf.scene.getObjectByName(sourceName);
        if(!targetName||!source)continue;
        const parent=source.parent?.getWorldQuaternion(new T.Quaternion())||new T.Quaternion();
        const inverse=source.getWorldQuaternion(new T.Quaternion()).invert();
        tracks.set(targetName,{interpolant:track.createInterpolant(new Float32Array(4)),parent,inverse});
      }
      animationClips.set(clip.name,{duration:clip.duration,tracks});
    }
    return {clips:[...animationClips.keys()],bones:animationClips.get('Walk_Loop')?.tracks.size||0};
  }
  function sampleClip(clip,name,time,result){
    const track=clip?.tracks.get(name);
    if(!track)return false;
    result.fromArray(track.interpolant.evaluate(time%clip.duration));
    result.premultiply(track.parent).multiply(track.inverse).normalize();
    return true;
  }
  function authoredPose(figure,pose,walk){
    const idle=animationClips.get('Idle_Loop');
    const walking=animationClips.get('Walk_Loop');
    if(!idle||!walking)return false;
    const free=['walk','idle','wait','look','talk','yield','doze'].includes(pose);
    // The motion clip was authored on a different arm bind pose. Retarget only its torso.
    for(const name of torsoBones){
      const bone=figure.bones[name];
      const lower=name==='hips';
      if(!bone||(!free&&!lower))continue;
      if(!sampleClip(idle,name,figure.clock+figure.seed,clipIdle))continue;
      clipIdle.slerp(neutralRotation,lower?.82:.74);
      if(sampleClip(walking,name,figure.gaitPhase*walking.duration,clipWalk)){
        clipWalk.slerp(neutralRotation, lower?.78:.65);
        clipIdle.slerp(clipWalk,walk);
      }
      const correction=figure.frames.get(name);
      clipValue.copy(correction).invert().multiply(clipIdle).multiply(correction);
      bone.quaternion.multiply(clipValue);
    }
    return true;
  }
  function getPerson(id) { return patrons.find(person => person.id === id); }
  function setExpression(vrm, name, value) {
    const manager = vrm.expressionManager;
    if (manager?.setValue) manager.setValue(name, value);
  }
  function resetBones(figure) {
    for (const [name, rest] of figure.rest) {
      const node = figure.bones[name];
      node.position.copy(rest.position);
      node.quaternion.copy(rest.quaternion);
      node.scale.copy(rest.scale);
    }
  }
  function rotate(figure, name, x = 0, y = 0, z = 0) {
    const bone = figure.bones[name], rest = figure.rest.get(name);
    if (!bone || !rest) return;
    targetRotation.setFromEuler(new T.Euler(x,y,z,'XYZ'));
    if(['hips','spine','chest','upperChest','neck','head','leftEye','rightEye'].includes(name)){
      const frame=figure.frames.get(name);
      clipValue.copy(frame).invert().multiply(targetRotation).multiply(frame);
      bone.quaternion.copy(rest.quaternion).multiply(clipValue);
    }else bone.quaternion.copy(rest.quaternion).multiply(targetRotation);
  }
  function aimBone(node, localAxis, worldTarget) {
    node.getWorldPosition(point);
    targetDirection.copy(worldTarget).sub(point).normalize();
    node.parent.getWorldQuaternion(parentRotation);
    inverseRotation.copy(parentRotation).invert();
    targetDirection.applyQuaternion(inverseRotation);
    node.quaternion.setFromUnitVectors(localAxis, targetDirection);
    node.updateWorldMatrix(false,true);
  }
  function makePhone(root) {
    const group = new T.Group();
    const frameMaterial = new T.MeshStandardMaterial({color:'#343c46',roughness:.44});
    const screenMaterial = new T.MeshStandardMaterial({color:'#b4c9c4',emissive:'#75a2a6',emissiveIntensity:.20,roughness:.40});
    const frame = new T.Mesh(new T.BoxGeometry(.067,.122,.010),frameMaterial);
    const screen = new T.Mesh(new T.PlaneGeometry(.058,.103),screenMaterial);
    screen.position.z=.0058;group.add(frame,screen);root.add(group);group.visible=false;
    const cloth=new T.Group();root.add(cloth);cloth.visible=false;
    const clothMaterial=new T.MeshStandardMaterial({color:'#c7c1ac',roughness:.98});
    const foldMaterial=new T.MeshStandardMaterial({color:'#b0aa96',roughness:.99});
    const clothGeometry=new T.BoxGeometry(.255,.018,.152);
    const sheet=new T.Mesh(clothGeometry,clothMaterial);cloth.add(sheet);
    const folded=new T.Mesh(clothGeometry,foldMaterial);folded.position.set(.008,.017,-.006);folded.scale.set(.93,.6,.92);cloth.add(folded);
    return {group,cloth,dispose(){
      frame.geometry.dispose();screen.geometry.dispose();clothGeometry.dispose();
      frameMaterial.dispose();screenMaterial.dispose();clothMaterial.dispose();foldMaterial.dispose();
      root.remove(group,cloth);
    }};
  }
  function attach(id, vrm, root = vrm.scene, face = null) {
    if (!vrm?.humanoid?.getNormalizedBoneNode || !root) throw new Error('A normalized VRM human skeleton is required.');
    detach(id);
    const bones = {}, rest = new Map(),frames = new Map();
    for (const name of names) {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      if (!node) continue;
      bones[name] = node;
      rest.set(name,{position:node.position.clone(),quaternion:node.quaternion.clone(),scale:node.scale.clone()});
    }
    if (!bones.hips || !bones.head) throw new Error('Avatar is missing its hips or head bone.');
    const person = getPerson(id);
    const position = world(person?.x ?? 450,person?.y ?? 260);
    root.position.set(position.x,.085,position.z);
    root.updateWorldMatrix(true,true);
    root.getWorldPosition(rootPosition);root.getWorldQuaternion(rootRotation);root.getWorldScale(rootScale);
    const invRoot = rootRotation.clone().invert();
    for(const [name,node]of Object.entries(bones))frames.set(name,invRoot.clone().multiply(node.parent.getWorldQuaternion(new T.Quaternion())));
    const legs = [];
    const armRigs = [];
    for (const side of arms) {
      const arm=bones[`${side}UpperArm`],elbow=bones[`${side}LowerArm`],hand=bones[`${side}Hand`];
      if(arm&&elbow&&hand){
        const a=arm.getWorldPosition(new T.Vector3()),b=elbow.getWorldPosition(new T.Vector3()),c=hand.getWorldPosition(new T.Vector3());
        const fingers=[];
        for(const finger of fingerNames){
          const chain=['Proximal','Intermediate','Distal'].map(section=>bones[`${side}${finger}${section}`]);
          if(chain.some(node=>!node))continue;
          const p=chain[0].getWorldPosition(new T.Vector3()),q=chain[1].getWorldPosition(new T.Vector3()),r=chain[2].getWorldPosition(new T.Vector3());
          const u=q.clone().sub(p),v=r.clone().sub(q);
          const axis=u.cross(v);
          if(axis.lengthSq()<1e-10)axis.set(0,0,side==='left'?-1:1).applyQuaternion(rootRotation);
          axis.normalize().applyQuaternion(invRoot);
          for(const [i,section]of ['Proximal','Intermediate','Distal'].entries()){
            fingers.push({name:`${side}${finger}${section}`,axis:axis.clone(),amount:[1,.8,.6][i]});
          }
        }
        armRigs.push({side,upper:arm,lower:elbow,hand,a:a.distanceTo(b),b:b.distanceTo(c),upperAxis:elbow.position.clone().normalize(),
          lowerAxis:hand.position.clone().normalize(),restDirection:c.clone().sub(b).normalize().applyQuaternion(invRoot),
          handRest:invRoot.clone().multiply(hand.getWorldQuaternion(new T.Quaternion())),fingers,wristPose:null,angles:null,tableLift:0});
      }
      const upper = bones[`${side}UpperLeg`], lower = bones[`${side}LowerLeg`], foot = bones[`${side}Foot`];
      if (!upper || !lower || !foot) continue;
      const a=upper.getWorldPosition(new T.Vector3()), b=lower.getWorldPosition(new T.Vector3()), c=foot.getWorldPosition(new T.Vector3());
      const anchor=c.clone().sub(rootPosition).applyQuaternion(invRoot);
      const footRest=invRoot.clone().multiply(foot.getWorldQuaternion(new T.Quaternion()));
      legs.push({side,upper,lower,foot,toes:bones[`${side}Toes`],a:a.distanceTo(b),b:b.distanceTo(c),
        upperAxis:lower.position.clone().normalize(),lowerAxis:foot.position.clone().normalize(),anchor,footRest,
        pitch:0,planted:null,contact:false,
        swing:null,renderTarget:null,previousPhase:0,plantYaw:0});
    }
    const styleIndex = profiles.indexOf(id);
    const style = styleIndex < 0 ? 9+Array.from(id).reduce((sum,ch)=>((sum*31)+ch.charCodeAt(0))>>>0,0)%31 : styleIndex;
    const seed = style * 1.713 + .47;
    const dominantSide = style%2===0 ? 1 : -1;
    for (const leg of legs) {
      const side = leg.side==='left' ? 1 : -1;
      leg.stanceOffset = side*dominantSide*(.016 + (style%4)*.006);
      leg.toeOut = side*(.05 + ((style+side+1)%4)*.013);
    }
    const figure = {id,vrm,root,actor:root,bones,rest,frames,face,legs,arms:armRigs,person,style,seed,scale:Math.max(.001,rootScale.y),
      lastX:null,lastZ:null,visualX:position.x,visualZ:position.z,walk:0,pose:'idle',age:0,clock:0,
      blinkAt:1.3+(style%9)*.31,blinkStart:-10,gestureAt:2.4+(style%7)*.64,
      gestureStart:-10,gestureDuration:0,gestureKind:style%4,weight:dominantSide*.014,weightTarget:dominantSide*.014,
      headYaw:0,headPitch:0,bodyLean:0,lookTarget:new T.Object3D(),phone:makePhone(root),
      stride:.58,gaitPhase:.18,gaitActive:false,nextLead:1,stoppedFor:0,
      startDistance:0,speed:0,velocityX:0,velocityZ:0,travelYaw:0,yawVelocity:0,
      hipDrop:0,turnFoot:0,previousPose:new Map(),poseInitialized:false};
    if(vrm.lookAt) vrm.lookAt.target=figure.lookTarget;
    actors.set(id,figure);
    updateFigure(figure,null,0,0);
    return figure;
  }
  function detach(id) {
    const figure=actors.get(id);
    if(!figure)return;
    if(figure.vrm.lookAt?.target===figure.lookTarget)figure.vrm.lookAt.target=null;
    figure.phone.dispose();actors.delete(id);
  }
  function choosePose(figure,mind,moving) {
    const person=figure.person,activity=person?.activity||'';
    if(activity==='talking to you'||globalThis.laundryVisitor?.talkingTo===figure.id)return 'talk';
    if(moving)return 'walk';
    if(activity.includes('letting someone pass'))return 'yield';
    if(mind?.phase==='servicing')return 'repair';
    if(mind?.phase==='checking')return 'inspect';
    if(mind?.phase==='folding')return 'fold';
    if(person?.prop==='phone'&&(mind?.phase?.endsWith('wait')||mind?.phase==='done'))return 'phone';
    if(person?.prop==='book'&&mind?.phase==='done')return 'read';
    if(figure.style===3&&mind?.phase==='done')return 'doze';
    if(activity.includes('looking')||mind?.scan>0)return 'look';
    if(mind?.phase?.endsWith('wait'))return 'wait';
    return 'idle';
  }
  function landingPoint(leg, ahead, yaw, result) {
    result.set(leg.anchor.x, leg.anchor.y, leg.anchor.z + ahead);
    result.applyAxisAngle(axisY, yaw).add(rootPosition);
    return result;
  }
  function shoeFits(leg, x, z, yaw) {
    const heading = yaw + leg.toeOut;
    const dx = Math.sin(heading), dz = Math.cos(heading);
    const width = clamp((leg.a + leg.b) * .126, .076, .112);
    return safeLimbStep(x-.036*dx, z-.036*dz, x+.130*dx, z+.130*dz, width);
  }
  function keepShoeClear(leg, target, yaw) {
    if (!safeLimbStep || shoeFits(leg, target.x, target.z, yaw)) return target;
    const previous = leg.actualTarget;
    const previousFits = previous && shoeFits(leg, previous.x, previous.z, yaw);
    const x = previousFits ? previous.x : rootPosition.x;
    const z = previousFits ? previous.z : rootPosition.z;
    if (!shoeFits(leg, x, z, yaw)) return target;
    let clear = 0, blocked = 1;
    for (let i=0;i<6;i++) {
      const middle = (clear + blocked) / 2;
      if (shoeFits(leg, x + (target.x-x)*middle, z + (target.z-z)*middle, yaw)) clear=middle;
      else blocked=middle;
    }
    target.x = x + (target.x-x)*clear;
    target.z = z + (target.z-z)*clear;
    return target;
  }
  function beginStep(figure, leg, cycle, turn = false) {
    const yaw = turn ? figure.root.rotation.y : figure.travelYaw;
    const front = turn ? leg.stanceOffset : figure.stride * .275;
    const remaining = turn ? 0 : figure.stride * (1 - cycle);
    const end = landingPoint(leg, front + remaining, yaw, new T.Vector3());
    keepShoeClear(leg, end, yaw);
    leg.swing = {
      start: (leg.actualTarget || leg.renderTarget).clone(), end, startPhase: cycle, progress: 0,
      elapsed: 0, duration: turn ? .30 : .20, turn, stopping: false, landingYaw: yaw
    };
    leg.contact = false;
    leg.planted = null;
    leg.deferredStep = false;
    leg.renderTarget.copy(leg.swing.start);
  }
  function smoothBodyPose(figure, dt) {
    const alpha = figure.poseInitialized ? 1 - Math.exp(-dt * 13) : 1;
    for (const [name] of figure.rest) {
      if (name.includes('Leg') || name.includes('Foot') || name.includes('Toes')) continue;
      if (name === 'head' || name === 'neck' || name.endsWith('Eye')) continue;
      if (armBonePattern.test(name)) continue;
      const node = figure.bones[name];
      const previous = figure.previousPose.get(name);
      if (previous) node.quaternion.copy(previous.slerp(node.quaternion, alpha));
      else figure.previousPose.set(name, node.quaternion.clone());
    }
    figure.poseInitialized = true;
  }
  function placeArms(figure, left, right, pose, dt) {
    const {root} = figure;
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(rootRotation);
    for (const rig of figure.arms) {
      const isLeft = rig.side === 'left';
      const side = isLeft ? 1 : -1;
      const wanted = isLeft ? left : right;
      if (rig.angles) {
        for (const angle of armAngles) rig.angles[angle] = mix(rig.angles[angle], wanted[angle], dt, 12);
      } else rig.angles = {...wanted};
      const {pitch, flex, upperSpread, forearmSpread} = rig.angles;
      rig.upper.getWorldPosition(shoulderPosition);
      for (const pullBack of retraction) {
        const reach = 1 - pullBack;
        const armPitch = -.02 + (pitch + .02)*reach;
        const armSpread = .09 + (upperSpread - .09)*reach;
        direction.set(side * Math.sin(armSpread), -Math.cos(armPitch) * Math.cos(armSpread),
          -Math.sin(armPitch) * Math.cos(armSpread)).applyQuaternion(rootRotation);
        elbowTarget.copy(shoulderPosition).addScaledVector(direction, rig.a);
        const forearmPitch = armPitch - (.13 + (flex - .13)*reach);
        const foldPitch = -Math.acos(clamp((elbowTarget.y - .982) / rig.b, 0, 1));
        if (pullBack === 0) {
          // Keep the cloth just above the folding surface.
          const lift = pose === 'fold' ? Math.min(0, foldPitch - forearmPitch) : 0;
          rig.tableLift = mix(rig.tableLift, lift, dt, 19);
        }
        const raisedPitch = forearmPitch + rig.tableLift*reach;
        const spread = forearmSpread*reach;
        forearmDirection.set(side * Math.sin(spread), -Math.cos(raisedPitch) * Math.cos(spread),
          -Math.sin(raisedPitch) * Math.cos(spread)).applyQuaternion(rootRotation);
        wristTarget.copy(elbowTarget).addScaledVector(forearmDirection, rig.b);
        if (!safeLimbStep) break;
        fingertipTarget.copy(wristTarget).addScaledVector(forearmDirection,rig.b*.58);
        if (safeLimbStep(shoulderPosition.x,shoulderPosition.z,elbowTarget.x,elbowTarget.z,.079,
          Math.min(shoulderPosition.y,elbowTarget.y)-.079) &&
          safeLimbStep(elbowTarget.x,elbowTarget.z,fingertipTarget.x,fingertipTarget.z,.070,
            Math.min(elbowTarget.y,fingertipTarget.y)-.070)) break;
      }
      aimBone(rig.upper, rig.upperAxis, elbowTarget);
      aimBone(rig.lower, rig.lowerAxis, wristTarget);
    }
  }
  function relaxHands(figure,pose,handTurn,dt){
    figure.root.updateWorldMatrix(true,true);
    figure.root.getWorldQuaternion(rootRotation);
    const grip=pose==='phone'?.20:pose==='repair'?.15:pose==='fold'||pose==='read'?.10:0;
    for(const rig of figure.arms){
      rig.lower.getWorldPosition(point);
      rig.hand.getWorldPosition(direction);
      direction.sub(point).normalize();
      forearmDirection.copy(direction).applyQuaternion(inverseRotation.copy(rootRotation).invert());
      targetRotation.setFromUnitVectors(rig.restDirection,forearmDirection).multiply(rig.handRest).premultiply(rootRotation);
      // A neutral hand follows the forearm with its palm resting toward the thigh.
      const twist=grip?clamp(handTurn,-.10,.10):0;
      if(twist){
        rollRotation.setFromAxisAngle(direction,(rig.side==='left'?1:-1)*twist);
        targetRotation.premultiply(rollRotation);
      }
      rig.hand.parent.getWorldQuaternion(parentRotation);
      targetRotation.premultiply(parentRotation.invert());
      if(rig.wristPose)rig.wristPose.slerp(targetRotation,1-Math.exp(-dt*16));
      else rig.wristPose=targetRotation.clone();
      rig.hand.quaternion.copy(rig.wristPose);
      for(const finger of rig.fingers){
        const frame=figure.frames.get(finger.name),rest=figure.rest.get(finger.name);
        fingerAxis.copy(finger.axis).applyQuaternion(inverseRotation.copy(frame).invert());
        rollRotation.setFromAxisAngle(fingerAxis,grip*finger.amount);
        figure.bones[finger.name].quaternion.copy(rest.quaternion).multiply(rollRotation);
      }
    }
  }
  function solveNaturalFeet(figure, dt) {
    const {root, bones, legs} = figure;
    root.updateWorldMatrix(true, true);
    root.getWorldQuaternion(rootRotation);
    root.getWorldPosition(rootPosition);
    for (const leg of legs) {
      if (leg.renderTarget) continue;
      leg.planted = landingPoint(leg, leg.stanceOffset, root.rotation.y, new T.Vector3());
      keepShoeClear(leg,leg.planted,root.rotation.y);
      leg.renderTarget = leg.planted.clone();
      leg.plantYaw = root.rotation.y;
      leg.contact = true;
    }
    // A body turn includes a small repositioning step instead of rotating a planted shoe.
    if (!figure.gaitActive && !legs.some(leg => leg.swing)) {
      const needsTurn = legs.some(leg => Math.abs(angle(root.rotation.y - leg.plantYaw)) > .32);
      if (needsTurn && legs.length) {
        const index = figure.turnFoot % legs.length;
        beginStep(figure, legs[index], 0, true);
        figure.turnFoot = (index + 1) % legs.length;
      }
    }
    const goals = [];
    const stance = .62;
    for (const [index, leg] of legs.entries()) {
      const cycle = (figure.gaitPhase + index * .5) % 1;
      const otherSwing = legs.some(other => other !== leg && other.swing && other.swing.progress < .90);
      const startDue = cycle >= stance && (leg.previousPhase < stance || leg.deferredStep);
      if (figure.gaitActive && !leg.swing && startDue && otherSwing) leg.deferredStep = true;
      if (figure.gaitActive && !leg.swing && startDue && !otherSwing) {
        beginStep(figure, leg, cycle);
      }
      let pitch = 0;
      if (leg.swing) {
        const swing = leg.swing;
        swing.elapsed += dt;
        if (swing.turn) {
          swing.progress = clamp(swing.elapsed / swing.duration, 0, 1);
        } else if (figure.gaitActive && !swing.stopping) {
          const passed = cycle < swing.startPhase ? 1 : (cycle - swing.startPhase) / Math.max(.01, 1 - swing.startPhase);
          swing.progress = Math.max(swing.progress, clamp(passed, 0, 1));
          if (swing.progress < .72) {
            const remaining = figure.stride * Math.max(0, 1 - cycle);
            landingPoint(leg, figure.stride * .275 + remaining, figure.travelYaw, point);
            swing.end.lerp(point, 1 - Math.exp(-dt * 10));
            swing.landingYaw += angle(figure.travelYaw - swing.landingYaw) * (1 - Math.exp(-dt * 9));
          }
        } else {
          if (!swing.stopping) {
            swing.stopping = true;
            swing.stopFrom = swing.progress;
            swing.elapsed = 0;
            const forward = direction.set(Math.sin(figure.travelYaw), 0, Math.cos(figure.travelYaw));
            const ahead = clamp(point.copy(leg.renderTarget).sub(rootPosition).dot(forward), -.08, .13);
            swing.stopTarget = landingPoint(leg, ahead, figure.travelYaw, new T.Vector3());
          }
          const finish = smooth(clamp(swing.elapsed / .20, 0, 1));
          swing.progress = swing.stopFrom + (1 - swing.stopFrom) * finish;
          swing.end.lerp(swing.stopTarget, 1 - Math.exp(-dt * 15));
        }
        keepShoeClear(leg,swing.end,swing.landingYaw);
        const progress = smooth(swing.progress);
        footTarget.copy(swing.start).lerp(swing.end, progress);
        const lift = swing.turn ? .028 : .030 + clamp(figure.speed / .8, 0, 1) * .030;
        footTarget.y += Math.sin(swing.progress * Math.PI) ** 1.35 * lift;
        // The heel leaves last, and the swinging shoe prepares a soft heel-first landing.
        const pushOff = 1 - smooth(clamp(swing.progress / .23, 0, 1));
        const heelLead = smooth(clamp((swing.progress - .48) / .52, 0, 1));
        pitch = swing.turn ? 0 : pushOff*.13 - heelLead*.09;
        const gap = leg.renderTarget.distanceTo(footTarget);
        if (gap > 0) leg.renderTarget.lerp(footTarget, Math.min(1, dt * Math.max(2.1, figure.speed * 3.2) / gap));
        if (swing.progress >= .999 && leg.renderTarget.distanceTo(swing.end) < .006) {
          leg.planted = leg.renderTarget.clone();
          leg.planted.y = rootPosition.y + leg.anchor.y;
          leg.plantYaw = swing.landingYaw;
          leg.swing = null;
          leg.contact = true;
          figure.nextLead = index === 0 ? 1 : 0;
        }
      } else {
        footTarget.copy(leg.planted);
        if (figure.gaitActive) {
          const heel = 1 - smooth(clamp(cycle / .11, 0, 1));
          const toe = smooth(clamp((cycle - .48) / .14, 0, 1));
          pitch = -heel * .07 + toe * .13;
        }
        leg.renderTarget.copy(footTarget);
      }
      leg.previousPhase = cycle;
      leg.pitch = mix(leg.pitch, pitch, dt, 18);
      footTarget.copy(leg.renderTarget);
      if (!leg.swing) {
        const contactZ = leg.pitch > 0 ? .13 : -.045;
        footTarget.y += Math.max(0, leg.anchor.y * (Math.cos(leg.pitch) - 1) + contactZ * Math.sin(leg.pitch));
      }
      const yaw = leg.swing ? leg.swing.landingYaw : leg.plantYaw;
      keepShoeClear(leg,footTarget,yaw);
      leg.renderTarget.x=footTarget.x;
      leg.renderTarget.z=footTarget.z;
      if (!leg.swing && leg.planted) {
        leg.planted.x=footTarget.x;
        leg.planted.z=footTarget.z;
      }
      if(!leg.actualTarget)leg.actualTarget=new T.Vector3();
      leg.actualTarget.copy(footTarget);
      goals.push({leg, target: footTarget.clone(), yaw});
    }
    // The pelvis rises over the supporting leg, then lowers as the next foot reaches out.
    let requiredDrop = .006;
    for (const {leg, target} of goals) {
      leg.upper.getWorldPosition(hipPosition);
      const horizontal = (hipPosition.x - target.x) ** 2 + (hipPosition.z - target.z) ** 2;
      const reach = leg.a + leg.b - .006;
      const height = Math.sqrt(Math.max(.01, reach * reach - horizontal));
      requiredDrop = Math.max(requiredDrop, hipPosition.y - target.y - height);
    }
    figure.hipDrop = mix(figure.hipDrop, clamp(requiredDrop, 0, .12), dt, 10);
    const transfer = .5 + .5*Math.cos(figure.gaitPhase * Math.PI * 4);
    const drop = Math.max(requiredDrop, figure.hipDrop) + transfer*.012*figure.walk;
    const scale = bones.hips.parent.getWorldScale(rootScale).y || 1;
    bones.hips.position.y -= clamp(drop, 0, .13) / scale;
    root.updateWorldMatrix(true, true);
    for (const {leg, target, yaw} of goals) {
      leg.upper.getWorldPosition(hipPosition);
      direction.copy(target).sub(hipPosition);
      const distance = clamp(direction.length(), .03, leg.a + leg.b - .001);
      direction.normalize();
      bend.set(leg.side === 'left' ? .07 : -.07, 0, 1).applyQuaternion(rootRotation);
      bend.addScaledVector(direction, -bend.dot(direction)).normalize();
      const along = (leg.a * leg.a + distance * distance - leg.b * leg.b) / (2 * distance);
      const height = Math.sqrt(Math.max(0, leg.a * leg.a - along * along));
      kneeTarget.copy(hipPosition).addScaledVector(direction, along).addScaledVector(bend, height);
      aimBone(leg.upper, leg.upperAxis, kneeTarget);
      aimBone(leg.lower, leg.lowerAxis, target);
      leg.foot.parent.getWorldQuaternion(parentRotation);
      targetRotation.setFromAxisAngle(axisY, yaw+leg.toeOut);
      rollRotation.setFromAxisAngle(axisX, leg.pitch);
      targetRotation.multiply(rollRotation).multiply(leg.footRest);
      leg.foot.quaternion.copy(parentRotation).invert().multiply(targetRotation);
      if (leg.toes) rotate(figure, `${leg.side}Toes`, -Math.max(0, leg.pitch) * .6);
    }
  }
  function updateFigure(figure,mind,time,dt) {
    const person=getPerson(figure.id);
    if(!person)return;
    figure.person=person;
    const {root,bones,style}=figure;
    const coordinate=world(person.x,person.y);
    const jumps=Math.hypot(coordinate.x-figure.visualX,coordinate.z-figure.visualZ)>=.65;
    // Follow the physical route. A smoothed line can cut a corner that the route went around.
    const follow = jumps || !dt ? 1 : 1-Math.exp(-dt*33);
    let x = figure.visualX + (coordinate.x-figure.visualX)*follow;
    let z = figure.visualZ + (coordinate.z-figure.visualZ)*follow;
    let jump = jumps;
    if (safeVisualStep && !safeVisualStep(figure.visualX,figure.visualZ,x,z)) {
      if (safeVisualStep(coordinate.x,coordinate.z,coordinate.x,coordinate.z)) {
        x=coordinate.x;
        z=coordinate.z;
        jump=true;
      } else {
        x=figure.visualX;
        z=figure.visualZ;
      }
    }
    figure.visualX=x;
    figure.visualZ=z;
    const dx=figure.lastX===null?0:figure.visualX-figure.lastX;
    const dz=figure.lastZ===null?0:figure.visualZ-figure.lastZ;
    const distance=jump?0:Math.hypot(dx,dz);
    if(jump){
      for(const leg of figure.legs){leg.planted=null;leg.contact=false;leg.swing=null;leg.renderTarget=null;leg.actualTarget=null;}
      figure.gaitActive=false;figure.startDistance=0;figure.hipDrop=0;
    }
    const speed=dt>0?distance/dt:0;
    const moving=speed>.025;
    figure.speed=mix(figure.speed,speed,dt,9);
    figure.velocityX=mix(figure.velocityX,dt>0&&distance?dx/dt:0,dt,11);
    figure.velocityZ=mix(figure.velocityZ,dt>0&&distance?dz/dt:0,dt,11);
    figure.stoppedFor=moving?0:figure.stoppedFor+dt;
    figure.startDistance+=distance;
    if(!figure.gaitActive&&figure.startDistance>.025&&figure.speed>.06){
      figure.gaitActive=true;figure.gaitPhase=figure.nextLead===0?.68:.18;
      for(const [index,leg]of figure.legs.entries())leg.previousPhase=Math.min((figure.gaitPhase+index*.5)%1,.619);
    }
    if(figure.stoppedFor>.10){figure.gaitActive=false;figure.startDistance=0;}
    figure.lastX=figure.visualX;figure.lastZ=figure.visualZ;
    figure.walk=mix(figure.walk,figure.gaitActive?clamp(.58+figure.speed*.50,.58,1):0,dt,figure.gaitActive?7:6);
    const reach=figure.legs.length?Math.min(...figure.legs.map(leg=>leg.a+leg.b)):.8;
    const strideTarget=reach*(.44+.42*clamp(figure.speed/.8,0,1))*(.95+(style%5)*.024);
    figure.stride=mix(figure.stride,clamp(strideTarget,.30,.85),dt,2.4);
    if(figure.gaitActive)figure.gaitPhase=(figure.gaitPhase+distance/figure.stride)%1;
    if(time!==0)figure.clock+=dt;
    const pose=choosePose(figure,mind,figure.gaitActive||figure.walk>.18);
    if(pose!==figure.pose){figure.pose=pose;figure.age=0;}else figure.age+=dt;
    const t=figure.clock,age=figure.age,walk=figure.walk;
    const wanted=Math.PI/2-(mind?.heading??person.phase??0);
    if(Math.hypot(figure.velocityX,figure.velocityZ)>.07)figure.travelYaw=Math.atan2(figure.velocityX,figure.velocityZ);
    let bodyWanted=figure.gaitActive?figure.travelYaw:wanted;
    const lookDifference=angle(wanted-root.rotation.y);
    if(!figure.gaitActive&&pose!=='talk'){
      bodyWanted=Math.abs(lookDifference)>.52?wanted-Math.sign(lookDifference)*.20:root.rotation.y;
    }
    const turn=angle(bodyWanted-root.rotation.y);
    const turnSpeed=figure.gaitActive?3.6:1.35;
    const requested=clamp(turn*5,-turnSpeed,turnSpeed);
    figure.yawVelocity+=clamp(requested-figure.yawVelocity,-dt*11,dt*11);
    const yawStep=figure.yawVelocity*dt;
    root.rotation.y+=Math.abs(yawStep)>Math.abs(turn)?turn:yawStep;
    root.position.set(figure.visualX,.085,figure.visualZ);
    resetBones(figure);
    const left={pitch:-.025,flex:.115,upperSpread:.093,forearmSpread:.027};
    const right={pitch:-.018,flex:.135,upperSpread:.101,forearmSpread:.018};
    let lean=0,headPitch=.015,headYaw=clamp(angle(wanted-root.rotation.y)*.75,-.55,.55),handTurn=0;
    const phase=figure.gaitPhase;
    const strideWave=Math.sin(phase*Math.PI*2);
    if(pose==='walk') {
      const pace=walk*(.19+(style%4)*.023);
      left.pitch=-.047-strideWave*pace;right.pitch=-.042+strideWave*pace*.92;
      left.flex=.13+Math.max(0,strideWave)*.17;right.flex=.145+Math.max(0,-strideWave)*.15;
      left.upperSpread=.082;right.upperSpread=.086;
      lean=(.025+Math.min(.020,figure.speed*.025))*walk;
    } else if(pose==='fold') {
      const f=(age%3.7)/3.7;
      const reach=smooth(clamp(f/.28,0,1))-smooth(clamp((f-.70)/.24,0,1));
      const across=smooth(clamp((f-.27)/.30,0,1))-smooth(clamp((f-.73)/.20,0,1));
      left.pitch=-.22-reach*.14;right.pitch=-.28-reach*.11;
      left.flex=.49+across*.11;right.flex=.46+reach*.09;
      left.forearmSpread=-.20-across*.20;right.forearmSpread=-.24;
      lean=.10;headPitch=.34;handTurn=.08;
    } else if(pose==='inspect') {
      const reach=smooth(clamp(age/.65,0,1));
      right.pitch=-.06-.31*reach;right.flex=.17+.42*reach;right.forearmSpread=-.13*reach;
      left.flex=.20;headPitch=.12;
    } else if(pose==='repair') {
      const adjust=Math.sin(age*3.2);
      right.pitch=-.39;right.flex=.66+adjust*.07;right.forearmSpread=-.14;
      left.pitch=-.18;left.flex=.44;left.forearmSpread=-.17;
      headPitch=.23;lean=.07;handTurn=adjust*.07;
    } else if(pose==='phone') {
      right.pitch=-.16;right.flex=1.02;right.forearmSpread=-.24;left.flex=.26;headPitch=.31;
    } else if(pose==='read') {
      left.pitch=-.19;right.pitch=-.22;left.flex=.92;right.flex=.92;left.forearmSpread=-.25;right.forearmSpread=-.23;headPitch=.26;
    } else if(pose==='doze') {
      headPitch=.24;headYaw=.08;lean=.03;left.flex=.23;right.flex=.19;
    } else if(pose==='yield') {
      right.flex=.25;left.flex=.20;headYaw=clamp(turn*.7,-.36,.36);
    } else if(pose==='talk') {
      const visitor=globalThis.laundryVisitor;
      if(visitor){
        const visitorPoint=world(visitor.x,visitor.y);
        root.updateWorldMatrix(true,true);bones.head.getWorldPosition(point);
        const dx=visitorPoint.x-point.x,dz=visitorPoint.z-point.z;
        headYaw=clamp(angle(Math.atan2(dx,dz)-root.rotation.y),-.55,.55);
        headPitch=clamp(-Math.atan2((visitor.eyeHeight||1.58)-point.y,Math.hypot(dx,dz)),-.22,.20);
      }
      const sentence=age%6.1;
      const gesture=Math.sin(clamp(sentence/2.2,0,1)*Math.PI)*(sentence<2.2?1:0);
      const speakingHand=style%3===0 ? left : right;
      speakingHand.pitch=-.06-gesture*.08;
      speakingHand.flex=.18+gesture*.21;
      headPitch+=gesture*.025;
    }
    // A glance or weight change occurs once in a while, with long quiet intervals.
    if(t>=figure.gestureAt&&pose!=='walk') {
      figure.gestureStart=t;figure.gestureDuration=1.8+(style%3)*.35;
      figure.gestureKind=(figure.gestureKind+1)%4;
      figure.gestureAt=t+6.4+(style%4)*.93;
      if(figure.gestureKind===2)figure.weightTarget=figure.weightTarget>0?-.022:.022;
    }
    const progress=(t-figure.gestureStart)/Math.max(.1,figure.gestureDuration);
    const gesture=progress>0&&progress<1?Math.sin(progress*Math.PI)**2:0;
    if(['idle','wait','look','yield'].includes(pose)) {
      if(figure.gestureKind===0)headYaw+=gesture*(style%2?.19:-.19);
      if(figure.gestureKind===1){headPitch+=gesture*.09;left.flex+=gesture*.12;}
      if(figure.gestureKind===3){right.flex+=gesture*.11;right.pitch-=gesture*.034;}
    }
    const gaitWeight=strideWave*.018*walk;
    figure.weight=mix(figure.weight,figure.weightTarget*(1-walk)+gaitWeight,dt,walk>.2?12:2.4);
    const hipParentScale=bones.hips.parent.getWorldScale(rootScale).y||1;
    bones.hips.position.x+=figure.weight/hipParentScale;
    figure.bodyLean=mix(figure.bodyLean,lean,dt,5.5);
    const hipTwist=Math.cos(phase*Math.PI*2)*.052*walk;
    const weightRoll=figure.weight*1.3;
    rotate(figure,'hips',0,hipTwist,weightRoll);
    // Hips lead the step. The shoulders and head counter the rotation.
    rotate(figure,'spine',figure.bodyLean*.55,-hipTwist*.72,-weightRoll*.63);
    rotate(figure,'chest',figure.bodyLean*.45,-hipTwist*.86,-weightRoll*.54);
    const breath=time===0?0:Math.sin(t*1.45+figure.seed)*.0025;
    if(bones.chest){bones.chest.scale.x*=1+breath; bones.chest.scale.z*=1+breath*1.3;}
    figure.headPitch=mix(figure.headPitch,headPitch,dt,5.5);
    figure.headYaw=mix(figure.headYaw,headYaw,dt,5.5);
    rotate(figure,'neck',figure.headPitch*.22,figure.headYaw*.24,0);
    rotate(figure,'head',figure.headPitch*.78,figure.headYaw*.76+hipTwist*.32,-weightRoll*.10);
    if(!figure.vrm.lookAt){
      rotate(figure,'leftEye',clamp(figure.headPitch*.33,-.12,.12),figure.headYaw*.20,0);
      rotate(figure,'rightEye',clamp(figure.headPitch*.33,-.12,.12),figure.headYaw*.20,0);
    }
    authoredPose(figure,pose,walk);
    smoothBodyPose(figure,dt);
    solveNaturalFeet(figure,dt);
    placeArms(figure,left,right,pose,dt);
    relaxHands(figure,pose,handTurn,dt);
    root.updateWorldMatrix(true,true);
    const phone=figure.phone.group;
    phone.visible=pose==='phone';
    if(phone.visible&&bones.rightHand) {
      bones.rightHand.getWorldPosition(point);
      if(bones.rightLowerArm){
        bones.rightLowerArm.getWorldPosition(direction);
        direction.subVectors(point,direction).normalize();point.addScaledVector(direction,.037);
      }
      root.worldToLocal(point);phone.position.copy(point);
      phone.scale.setScalar(1/figure.scale);
      targetRotation.setFromAxisAngle(axisX,-2.20);
      phone.quaternion.copy(targetRotation);
    }
    const cloth=figure.phone.cloth;cloth.visible=pose==='fold'&&figure.age>.20;
    if(cloth.visible&&bones.leftHand&&bones.rightHand){
      bones.leftHand.getWorldPosition(point);bones.rightHand.getWorldPosition(direction);
      point.add(direction).multiplyScalar(.5);point.y-=.025;
      root.worldToLocal(point);cloth.position.copy(point);cloth.scale.setScalar(1/figure.scale);
      cloth.rotation.set(0,Math.sin(age*1.4)*.045,0);
    }
    if(t>=figure.blinkAt&&pose!=='doze') {
      figure.blinkStart=t;figure.blinkAt=t+3.0+(style%4)*.53+Math.sin(t+figure.seed)*.45;
    }
    const blinkAge=t-figure.blinkStart;
    const blink=pose==='doze'?.86:blinkAge>=0&&blinkAge<.16?Math.sin(blinkAge/.16*Math.PI):0;
    if(figure.face?.blink)figure.face.blink(blink);
    else setExpression(figure.vrm,'blink',blink);
    setExpression(figure.vrm,'relaxed',pose==='doze'?.20:.08);
    setExpression(figure.vrm,'happy',pose==='talk'?.10:.025);
    const speaking=pose==='talk'&&age<2.7?(.035+Math.sin(age*13)**2*.06)*smooth(clamp(age/.17,0,1))*(1-smooth(clamp((age-2.42)/.28,0,1))):0;
    if(figure.face?.speak)figure.face.speak(speaking);
    else setExpression(figure.vrm,'aa',speaking);
    bones.head.getWorldPosition(point);
    if(pose==='talk'&&globalThis.laundryVisitor) {
      const visitor=globalThis.laundryVisitor,p=world(visitor.x,visitor.y);
      figure.lookTarget.position.set(p.x,visitor.eyeHeight||1.58,p.z);
    }else {
      direction.set(Math.sin(root.rotation.y+figure.headYaw*.75),-.03-Math.max(0,figure.headPitch)*.6,Math.cos(root.rotation.y+figure.headYaw*.75));
      figure.lookTarget.position.copy(point).addScaledVector(direction,2.5);
    }
    figure.lookTarget.updateMatrixWorld(true);
  }
  return {
    actors,attach,detach,setAnimationSource,
    setPaused(value){paused=Boolean(value);},
    update(minds,time,dt){
      if(paused)return;
      const delta=clamp(Number.isFinite(dt)?dt:0,0,.10);
      for(const figure of actors.values())updateFigure(figure,minds?.get(figure.id),time,delta);
    },
    dispose(){for(const id of [...actors.keys()])detach(id);}
  };
}
