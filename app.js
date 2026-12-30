const $=id=>document.getElementById(id);
let files=[],course='',qs=[],i=0,tries=0,points=0,weak=[],voice=true,level='',sessionId=null;
for(let k=0;k<22;k++){const d=document.createElement('i'),z=4+Math.random()*14;d.className='dot';d.style.cssText=`width:${z}px;height:${z}px;left:${Math.random()*100}%;top:0;background:${['#e9c98a','#ff6f91','#fff1dc'][k%3]};animation-duration:${10+Math.random()*14}s;animation-delay:-${Math.random()*24}s`;document.body.prepend(d)}
function mood(m){$('app').className=m}
function say(text,m=''){
 mood(m);$('cap').textContent='';text.split(' ').forEach((w,k)=>{const e=document.createElement(k%4===1?'b':'span');e.textContent=w+' ';$('cap').append(e)});
 if(voice)voiceAgent.speak(text).catch(error=>{console.error('gemini_live_speech_failed',String(error?.message||error));$('voiceStatus').textContent='Voix naturelle indisponible. Réessaie dans un instant.'});
}
function fail(e){say(e&&e.code==='quota'?'Tu as atteint la limite du jour. Reviens demain.':e&&e.code==='auth'?'Reconnecte-toi.':e&&e.code==='config'?'La clé Gemini n’est pas encore activée.':'Ça n’a pas marché. Vérifie ta connexion et réessaie.')}
const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
function authHeader(session){return session?{Authorization:`Bearer ${session.access_token}`}:{}}
async function ai(body){
 const {data}=await db.auth.getSession();
 const r=await fetch('/api/ai',{method:'POST',headers:{'Content-Type':'application/json',...authHeader(data.session)},body:JSON.stringify({...body,session_id:body.session_id||sessionId})});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw{code:j.error};return j.text;
}
async function remember(userText,assistantText){
 if(!sessionId)return;const {data}=await db.auth.getSession();if(!data.session)return;
 await fetch('/api/ai',{method:'POST',headers:{'Content-Type':'application/json',...authHeader(data.session)},body:JSON.stringify({action:'remember',session_id:sessionId,user_text:userText,assistant_text:assistantText})});
}
const parse=t=>{const a=t.search(/[\[{]/),b=Math.max(t.lastIndexOf(']'),t.lastIndexOf('}'));return JSON.parse(t.slice(a,b+1))};
async function toJpeg(f){const b=await createImageBitmap(f),k=Math.min(1,1400/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.75).split(',')[1]}
function bytesToBase64(bytes){let s='';const step=0x8000;for(let i=0;i<bytes.length;i+=step)s+=String.fromCharCode(...bytes.subarray(i,i+step));return btoa(s)}
function downsample(input,from,to){if(from===to)return input;const ratio=from/to,out=new Float32Array(Math.round(input.length/ratio));for(let i=0;i<out.length;i++){const start=Math.floor(i*ratio),end=Math.min(Math.floor((i+1)*ratio),input.length);let sum=0;for(let j=start;j<end;j++)sum+=input[j];out[i]=sum/Math.max(1,end-start)}return out}
function pcm16(input){const out=new Int16Array(input.length);for(let i=0;i<input.length;i++)out[i]=Math.max(-1,Math.min(1,input[i]))*0x7fff;return new Uint8Array(out.buffer)}
class GeminiVoice{
 constructor(){this.ws=null;this.ready=null;this.audio=null;this.nextTime=0;this.sources=new Set();this.listening=false;this.speaking=false;this.lastSpeech=0;this.preRoll=[];this.inputText='';this.outputText=''}
 unlockAudio(){try{if(!this.audio)this.audio=new AudioContext({sampleRate:24000});if(this.audio.state==='suspended')this.audio.resume().catch(()=>{})}catch(error){console.warn('audio_context_unavailable',String(error?.message||error))}}
 async connect(){
  if(this.ws&&this.ws.readyState===1)return;
  if(this.ready)return this.ready;
  this.ready=(async()=>{
   $('voiceStatus').textContent='Connexion à la voix naturelle…';
   const {data}=await db.auth.getSession();if(!data.session)throw new Error('auth');
   const r=await fetch('/api/live-token',{method:'POST',headers:authHeader(data.session)});const j=await r.json();if(!r.ok)throw new Error(j.error||'live_token');
   await new Promise((resolve,reject)=>{
    const ws=new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(j.token)}`);this.ws=ws;
    const timer=setTimeout(()=>reject(new Error('live_timeout')),10000);
    ws.onopen=()=>ws.send(JSON.stringify({setup:{
     model:'models/gemini-live-1',
     generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Aoede'}},languageCode:'fr-FR'}},
     outputAudioTranscription:{},
     inputAudioTranscription:{},
     realtimeInputConfig:{automaticActivityDetection:{disabled:true}},
     systemInstruction:{parts:[{text:'Tu es Tata Prof, une professeure chaleureuse et vivante. Parle un français naturel et expressif, avec des intonations variées, des pauses courtes et une énergie encourageante, sans ton robotique ni exagération. Réponds uniquement en français, avec un humour bienveillant et des réponses courtes adaptées à un élève sénégalais.'}]},
     contextWindowCompression:{triggerTokens:'20000',slidingWindow:{targetTokens:'6000'}}
    }}));
    ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.error){clearTimeout(timer);reject(new Error(m.error.message||'live_api_error'));ws.close();return}if(m.setupComplete){clearTimeout(timer);$('voiceStatus').textContent='Voix naturelle prête';resolve()}this.receive(m)};
    ws.onerror=()=>{clearTimeout(timer);reject(new Error('live_socket'))};ws.onclose=()=>{this.ws=null;this.ready=null};
   });
  })();
  try{await this.ready}catch(e){this.ready=null;throw e}return this.ready;
 }
 receive(m){
  const sc=m.serverContent||{};
  if(sc.inputTranscription?.text)this.inputText+=sc.inputTranscription.text;
  if(sc.outputTranscription?.text){this.outputText+=sc.outputTranscription.text;$('voiceStatus').textContent=this.outputText}
  for(const part of sc.modelTurn?.parts||[]){if(part.inlineData?.data)this.play(part.inlineData.data)}
  if(sc.interrupted)this.clearAudio();
  if(sc.turnComplete){if(this.inputText)remember(this.inputText,this.outputText);this.inputText='';this.outputText='';$('voiceStatus').textContent='Voix prête'}
 }
 send(message){if(this.ws?.readyState!==1)return false;this.ws.send(JSON.stringify(message));return true}
 async speak(text){if(!voice)return;await this.connect();$('voiceStatus').textContent='Voix naturelle active';if(!this.send({realtimeInput:{text}}))throw new Error('live_socket_closed')}
 play(b64){this.unlockAudio();if(!this.audio)return;const raw=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));if(raw.length<=4)return;const pcm=new Int16Array(raw.buffer,raw.byteOffset,Math.floor(raw.byteLength/2));const buffer=this.audio.createBuffer(1,pcm.length,24000),channel=buffer.getChannelData(0);for(let i=0;i<pcm.length;i++)channel[i]=pcm[i]/32768;const src=this.audio.createBufferSource();src.buffer=buffer;src.connect(this.audio.destination);const start=Math.max(this.nextTime,this.audio.currentTime);src.start(start);this.nextTime=start+buffer.duration;this.sources.add(src);src.onended=()=>this.sources.delete(src);$('app').classList.add('talk')}
 clearAudio(){for(const s of this.sources){try{s.stop()}catch(e){}}this.sources.clear();this.nextTime=0;$('app').classList.remove('talk')}
 async startListening(){
  this.unlockAudio();await this.connect();if(this.listening)return;const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});const source=this.audio.createMediaStreamSource(stream),processor=this.audio.createScriptProcessor(2048,1,1),mute=this.audio.createGain();mute.gain.value=0;source.connect(processor);processor.connect(mute);mute.connect(this.audio.destination);this.stream=stream;this.processor=processor;this.listening=true;this.speaking=false;this.preRoll=[];this.inputText='';this.outputText='';$('voiceStatus').textContent='Écoute… parle naturellement';
  processor.onaudioprocess=e=>{if(!this.listening)return;const pcm=pcm16(downsample(e.inputBuffer.getChannelData(0),this.audio.sampleRate,16000));let rms=0;const f=e.inputBuffer.getChannelData(0);for(const v of f)rms+=v*v;rms=Math.sqrt(rms/Math.max(1,f.length));const now=performance.now();const chunk={data:bytesToBase64(pcm),rms};if(!this.speaking){this.preRoll.push(chunk);if(this.preRoll.length>6)this.preRoll.shift();if(rms>0.018){this.send({realtimeInput:{activityStart:{}}});for(const c of this.preRoll)this.send({realtimeInput:{audio:{data:c.data,mimeType:'audio/pcm;rate=16000'}}});this.speaking=true;this.lastSpeech=now;$('voiceStatus').textContent='Je t’écoute…'}}else if(rms>0.012){this.send({realtimeInput:{audio:{data:chunk.data,mimeType:'audio/pcm;rate=16000'}}});this.lastSpeech=now}else if(now-this.lastSpeech>=650){this.send({realtimeInput:{activityEnd:{}}});this.speaking=false;$('voiceStatus').textContent='Tata Prof réfléchit…'}};
 }
 stopListening(){if(!this.listening)return;if(this.speaking)this.send({realtimeInput:{activityEnd:{}}});this.listening=false;this.speaking=false;this.processor?.disconnect();this.stream?.getTracks().forEach(t=>t.stop());this.processor=null;this.stream=null;$('voiceStatus').textContent='Prêt à écouter'}
}
const voiceAgent=new GeminiVoice();
db.auth.onAuthStateChange((ev,session)=>{const on=!!session;$('login').hidden=on;$('out').hidden=!on;$('voiceControls').hidden=!on;if(!on){$('quiz').hidden=$('end').hidden=true;$('home').hidden=true}else if($('quiz').hidden&&$('end').hidden){$('home').hidden=false;if(ev==='SIGNED_IN')say('Envoie ton cours. Et j’espère que tu l’as ouvert au moins une fois !')}});
function authMessage(error,method){const m=String(error?.message||'').toLowerCase();if(m.includes('password')&&m.includes('6'))return 'Le mot de passe doit contenir au moins 6 caractères.';if(m.includes('already registered')||m.includes('already been registered')||m.includes('user already exists'))return 'Cette adresse possède déjà un compte. Connecte-toi plutôt.';if(m.includes('invalid login credentials'))return 'Adresse e-mail ou mot de passe incorrect.';if(m.includes('email not confirmed'))return 'Confirme ton adresse e-mail puis réessaie.';return method==='signUp'?'Création impossible : vérifie ton adresse e-mail et ton mot de passe.':'Connexion impossible : vérifie ton adresse e-mail et ton mot de passe.'}
function setAuthMode(mode){const creating=mode==='signUp';$('authTitle').textContent=creating?'Créer un compte':'Connexion';$('authHelp').textContent=creating?'Renseigne ton adresse e-mail et choisis un mot de passe.':'Connecte-toi pour retrouver tes révisions.';$('loginActions').hidden=creating;$('signupActions').hidden=!creating;$('pass').autocomplete=creating?'new-password':'current-password';$('email').focus()}
async function auth(method){const email=$('email').value.trim(),password=$('pass').value;if(!email||!password)return say('Renseigne ton adresse e-mail et ton mot de passe.');if(method==='signUp'&&password.length<6)return say('Le mot de passe doit contenir au moins 6 caractères.');try{const {data,error}=await db.auth[method]({email,password});if(error)return say(authMessage(error,method));if(method==='signUp'&&!data.session)say('Compte créé, mais la connexion automatique n’a pas abouti. Vérifie le réglage de confirmation e-mail dans Supabase.')}catch(error){say(authMessage(error,method))}}
let authMode='signInWithPassword';$('authForm').onsubmit=e=>{e.preventDefault();if(voice)voiceAgent.unlockAudio();auth(authMode)};$('showSignup').onclick=()=>{authMode='signUp';setAuthMode(authMode)};$('showSignin').onclick=()=>{authMode='signInWithPassword';setAuthMode(authMode)};$('out').onclick=()=>{voiceAgent.stopListening();return db.auth.signOut()};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js');
function updateCourseInputs(){$('names').textContent=files.map(f=>f.name).join(', ');$('go').disabled=!files.length&&!$('topic').value.trim()}
$('file').onchange=e=>{files=[...e.target.files];updateCourseInputs();e.target.value=''};
$('camera').onchange=e=>{if(e.target.files?.length)files=[...files,...e.target.files];updateCourseInputs();e.target.value=''};
$('cameraButton').onclick=()=>$('camera').click();$('topic').oninput=updateCourseInputs;
$('again').addEventListener('click',()=>{files=[];$('camera').value='';$('topic').value='';$('lessonPanel').hidden=true;$('lessonPanel').open=false;updateCourseInputs()});
$('voice').onclick=()=>{voice=!voice;$('voice').textContent=voice?'Voix active':'Voix coupée';if(voice)voiceAgent.unlockAudio();else{voiceAgent.clearAudio();$('voiceStatus').textContent='Voix coupée'}};
$('talk').onclick=async()=>{try{if(voiceAgent.listening){voiceAgent.stopListening();$('talk').textContent='Parler à Tata Prof'}else{$('talk').textContent='Arrêter l’écoute';await voiceAgent.startListening()}}catch(e){$('talk').textContent='Parler à Tata Prof';$('voiceStatus').textContent=e?.name==='NotAllowedError'?'Micro indisponible. Autorise son accès.':'Connexion à la voix naturelle impossible.'}};
async function readCourse(){let text='',imgs=[];const topic=$('topic').value.trim();if(topic)text=`Sujet prioritaire demandé par l’élève : ${topic}\n\n`;for(const f of files){if(f.type==='application/pdf'){const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;for(let p=1;p<=Math.min(pdf.numPages,40);p++){const page=await pdf.getPage(p),t=(await page.getTextContent()).items.map(x=>x.str).join(' ');if(t.trim().length>80)text+=t+'\n';else if(imgs.length<12){const v=page.getViewport({scale:1.6}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;imgs.push(await new Promise(r=>c.toBlob(r,'image/jpeg',.85)))}}}else imgs.push(f)}for(const f of imgs.slice(0,12))text+=await ai({action:'transcribe',image:await toJpeg(f)})+'\n';return text.slice(0,60000)}
$('go').onclick=async()=>{if(voice)voiceAgent.unlockAudio();const topic=$('topic').value.trim(),topicOnly=!files.length;if(topicOnly&&!topic)return;$('go').disabled=true;level=$('level').value;try{if(topicOnly){say(`Je te prépare un mini-cours sur ${topic}.`);const generated=parse(await ai({action:'topic',topic,level,n:$('n').value}));if(!generated?.lesson||!Array.isArray(generated.questions)||!generated.questions.length)throw new Error('topic_response');course=generated.lesson;qs=generated.questions;$('lessonTitle').textContent=`Mini-cours : ${topic}`;$('lessonText').textContent=course;$('lessonPanel').open=true;$('lessonPanel').hidden=false}else{$('lessonPanel').hidden=true;$('lessonPanel').open=false;say('Je lis ton cours. Ne bouge pas, ça peut prendre une minute.');course=await readCourse();if(!course.trim())throw new Error('empty_course')}const title=(topic||files.map(f=>f.name).join(', ')||'Révision').slice(0,120);const created=await db.from('study_sessions').insert({title,level,course_text:course}).select('id').single();if(created.error)throw created.error;sessionId=created.data.id;if(!topicOnly)qs=parse(await ai({action:'questions',course,level,n:$('n').value}));if(!Array.isArray(qs)||!qs.length)throw new Error('empty_questions');i=0;points=0;weak=[];$('home').hidden=true;$('quiz').hidden=false;ask()}catch(e){fail(e);$('go').disabled=false}};
function lock(b){$('send').disabled=$('idk').disabled=b}function ask(){tries=0;lock(false);$('send').hidden=$('idk').hidden=$('ans').hidden=false;$('next').hidden=true;$('ans').value='';$('ep').textContent=`Question ${i+1} sur ${qs.length}`;say(qs[i].q)}
async function grade(answer){lock(true);const q=qs[i];say('Hmm… laisse-moi voir ça.');try{const r=parse(await ai({action:'grade',course,level,q:q.q,a:q.a,answer,last:tries>0}));const ok=r.correct===true;say(String(r.message),ok?'happy':'angry');if(ok)points+=tries?.5:1;else tries++;if(ok||tries>1){if(!ok||tries)weak.push(q.q);$('send').hidden=$('idk').hidden=$('ans').hidden=true;$('next').hidden=false;$('next').textContent=i+1<qs.length?'Question suivante':'Voir mon résultat'}else{lock(false);$('idk').disabled=true;$('ans').value=''}}catch(e){fail(e);lock(false)}}
$('send').onclick=()=>{const a=$('ans').value.trim();if(a)grade(a)};$('idk').onclick=()=>grade('Je ne sais pas');$('next').onclick=()=>{if(++i<qs.length)return ask();const p=Math.round(points/qs.length*100);$('quiz').hidden=true;$('end').hidden=false;$('ep').textContent='Chapitre terminé';$('score').textContent=p+' %';$('bilan').textContent=weak.length?'À revoir : '+weak.join(' / '):'Aucune question à revoir.';db.from('results').insert({score:p,weak:weak.join(' / ')}).then(({error})=>error&&console.error(error));say(`Ta compréhension est de ${p} pour cent. ${p>=80?'Je suis fière de toi !':p>=50?'C’est pas mal, mais on peut mieux faire.':'On reprend tout depuis zéro !'}`,p>=50?'happy':'angry')};$('again').onclick=()=>{$('end').hidden=true;$('home').hidden=false;sessionId=null;files=[];$('file').value='';$('names').textContent='';$('go').disabled=true;$('ep').textContent='Tata Prof';say('Envoie le prochain chapitre.')};
