export function makeNightFilm(T, renderer) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1,1,1,-1,0,1);
  const quad = new T.Mesh(new T.PlaneGeometry(2,2));
  quad.frustumCulled=false;
  scene.add(quad);
  const frame = new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:true});
  // The final pass handles edge AA; a multisampled HDR scene duplicates the largest buffers.
  frame.samples=0;
  const glowA = new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  const glowB = new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  const vertexShader = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const filter = new T.ShaderMaterial({
    uniforms:{image:{value:frame.texture},direction:{value:new T.Vector2()},extract:{value:1}},
    vertexShader,
    fragmentShader:`
      uniform sampler2D image;
      uniform vec2 direction;
      uniform float extract;
      varying vec2 vUv;
      vec3 bright(vec2 p){
        vec3 color=texture2D(image,p).rgb;
        float peak=max(color.r,max(color.g,color.b));
        return mix(color,color*smoothstep(1.55,3.6,peak),extract);
      }
      void main(){
        vec3 sum=bright(vUv)*.227027;
        sum+=bright(vUv+direction*1.384615)*.316216;
        sum+=bright(vUv-direction*1.384615)*.316216;
        sum+=bright(vUv+direction*3.230769)*.070270;
        sum+=bright(vUv-direction*3.230769)*.070270;
        gl_FragColor=vec4(sum,1.);
      }`
  });
  const finish = new T.ShaderMaterial({
    uniforms:{image:{value:frame.texture},glow:{value:glowB.texture},grain:{value:0},strength:{value:.105},scan:{value:0},pixel:{value:new T.Vector2(1,1)}},
    vertexShader,
    fragmentShader:`
      uniform sampler2D image;
      uniform sampler2D glow;
      uniform float grain;
      uniform float strength;
      uniform float scan;
      uniform vec2 pixel;
      varying vec2 vUv;
      vec3 edgeAA(vec2 uv){
        vec3 nw=texture2D(image,uv+vec2(-1.,-1.)*pixel).rgb;
        vec3 ne=texture2D(image,uv+vec2(1.,-1.)*pixel).rgb;
        vec3 sw=texture2D(image,uv+vec2(-1.,1.)*pixel).rgb;
        vec3 se=texture2D(image,uv+vec2(1.,1.)*pixel).rgb;
        vec3 center=texture2D(image,uv).rgb;
        vec3 weights=vec3(.299,.587,.114);
        float a=dot(nw,weights),b=dot(ne,weights),c=dot(sw,weights),d=dot(se,weights),m=dot(center,weights);
        float lo=min(m,min(min(a,b),min(c,d))),hi=max(m,max(max(a,b),max(c,d)));
        if(hi-lo<max(.025,hi*.09))return center;
        vec2 direction=vec2(-((a+b)-(c+d)),(a+c)-(b+d));
        float reduce=max((a+b+c+d)*.03125,.0078125);
        direction=clamp(direction/(min(abs(direction.x),abs(direction.y))+reduce),vec2(-6.),vec2(6.))*pixel;
        vec3 first=.5*(texture2D(image,uv+direction*(-1./6.)).rgb+texture2D(image,uv+direction*(1./6.)).rgb);
        vec3 second=first*.5+.25*(texture2D(image,uv+direction*-.5).rgb+texture2D(image,uv+direction*.5).rgb);
        float luma=dot(second,weights);
        return luma<lo||luma>hi?first:second;
      }
      void main(){
        vec3 color=scan>.5?texture2D(image,vUv).rgb:edgeAA(vUv);
        if(scan<.5&&strength>0.)color+=texture2D(glow,vUv).rgb*strength;
        float luma=dot(color,vec3(.2126,.7152,.0722));
        color=mix(vec3(luma),color,.985);
        color=mix(color,color*vec3(.91,1.035,1.07),.18*(1.-smoothstep(.08,.55,luma))*(1.-scan));
        float noise=fract(sin(dot(gl_FragCoord.xy+grain,vec2(12.9898,78.233)))*43758.5453)-.5;
        color+=noise*.0012;
        color*=1.-.075*smoothstep(.27,.8,length((vUv-.5)*vec2(1.,.82)));
        gl_FragColor=vec4(max(color,0.),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const levels={high:{scale:1,bloomScale:.28,bloomHz:24},balanced:{scale:.9,bloomScale:.25,bloomHz:18},low:{scale:.76,bloomScale:.22,bloomHz:0}};
  const size=new T.Vector2();
  let quality='high',automatic=true;
  let width=0,height=0,outputWidth=0,outputHeight=0;
  let lastTime,firstTime,lastTierChange=0,lastBloom=-Infinity;
  let smoothedFrameMs=16.7,samples=0,renderCount=0,bloomCount=0;
  function setQuality(level='auto') {
    if(level==='auto'){automatic=true;return;}
    if(!levels[level])return;
    automatic=false;
    if(quality!==level){quality=level;lastBloom=-Infinity;}
  }
  function observeFrame(time,scan) {
    if(firstTime===undefined)firstTime=time;
    const dt=lastTime===undefined?0:(time-lastTime)*1000;lastTime=time;
    if(scan||dt<3||dt>100)return;
    smoothedFrameMs+=(dt-smoothedFrameMs)*.055;samples++;
    if(!automatic||samples<45||time-firstTime<1.5||time-lastTierChange<3)return;
    let next=quality;
    if(smoothedFrameMs>29&&quality!=='low')next='low';
    else if(smoothedFrameMs>23.5&&quality==='high')next='balanced';
    else if(smoothedFrameMs<18.2&&time-lastTierChange>7){
      if(quality==='low')next='balanced';else if(quality==='balanced')next='high';
    }
    if(next!==quality){quality=next;lastTierChange=time;lastBloom=-Infinity;}
  }
  function render(mainScene, mainCamera, time, scan=false) {
    observeFrame(time,scan);
    renderer.getDrawingBufferSize(size);
    const tier=levels[quality];
    const nextWidth=Math.max(1,Math.round(size.x*tier.scale)),nextHeight=Math.max(1,Math.round(size.y*tier.scale));
    if(nextWidth!==width || nextHeight!==height || size.x!==outputWidth || size.y!==outputHeight) {
      width=nextWidth;height=nextHeight;outputWidth=size.x;outputHeight=size.y;
      frame.setSize(width,height);
      finish.uniforms.pixel.value.set(1/width,1/height);
      lastBloom=-Infinity;
    }
    const glowWidth=Math.max(1,Math.floor(outputWidth*tier.bloomScale)),glowHeight=Math.max(1,Math.floor(outputHeight*tier.bloomScale));
    if(tier.bloomHz>0&&(glowA.width!==glowWidth||glowA.height!==glowHeight)){
      glowA.setSize(glowWidth,glowHeight);glowB.setSize(glowWidth,glowHeight);lastBloom=-Infinity;
    }
    renderer.setRenderTarget(frame);
    renderer.render(mainScene,mainCamera);
    if (!scan && tier.bloomHz>0 && time-lastBloom>=1/tier.bloomHz) {
      quad.material=filter;
      filter.uniforms.image.value=frame.texture;
      filter.uniforms.extract.value=1;
      filter.uniforms.direction.value.set(2.5/width,0);
      renderer.setRenderTarget(glowA);
      renderer.render(scene,camera);
      filter.uniforms.image.value=glowA.texture;
      filter.uniforms.extract.value=0;
      filter.uniforms.direction.value.set(0,1.7/glowA.height);
      renderer.setRenderTarget(glowB);
      renderer.render(scene,camera);
      lastBloom=time;bloomCount++;
    }
    quad.material=finish;
    finish.uniforms.scan.value=Number(scan);
    finish.uniforms.strength.value=tier.bloomHz>0?.105:0;
    finish.uniforms.grain.value=Math.floor(time*24);
    renderer.setRenderTarget(null);
    renderer.render(scene,camera);
    renderCount++;
  }
  return {render,setQuality,getQuality(){return quality;},getStats(){return {
    quality,automatic,renderScale:levels[quality].scale,offscreenSamples:frame.samples,
    estimatedFrameMs:smoothedFrameMs,frames:renderCount,bloomUpdates:bloomCount,
    scenePixels:width*height,bloomHz:levels[quality].bloomHz
  };},dispose(){
    frame.dispose();
    glowA.dispose();
    glowB.dispose();
    filter.dispose();
    finish.dispose();
    quad.geometry.dispose();
  }};
}

export function makeLaundryEnvironment(T,renderer) {
  const room=new T.Scene();
  room.background=new T.Color('#3c4855');
  const box=new T.Mesh(
    new T.BoxGeometry(12,7,9),
    new T.MeshBasicMaterial({color:'#575247',side:T.BackSide})
  );
  room.add(box);
  const cards=[];
  function card(w,h,color,p,rotation) {
    const material=new T.MeshBasicMaterial({color,side:T.DoubleSide});
    material.color.multiplyScalar(2.4);
    const mesh=new T.Mesh(new T.PlaneGeometry(w,h),material);
    mesh.position.set(...p);
    mesh.rotation.set(...rotation);
    cards.push(mesh);
    room.add(mesh);
  }
  card(7,.55,'#e8c998',[0,3.2,.9],[-Math.PI/2,0,0]);
  card(5,.4,'#d9bd91',[-1,3.2,-2],[-Math.PI/2,0,0]);
  card(9,2.3,'#5c8195',[0,.6,4.4],[0,0,0]);
  const pmrem=new T.PMREMGenerator(renderer);
  const environment=pmrem.fromScene(room,.035);
  pmrem.dispose();
  box.geometry.dispose();box.material.dispose();
  for(const mesh of cards){mesh.geometry.dispose();mesh.material.dispose();}
  return environment;
}
