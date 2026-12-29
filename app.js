const $=id=>document.getElementById(id);
let sample,files=[],course='',qs=[],i=0,tries=0,points=0,weak=[],voice=true,level='';
for(let k=0;k<22;k++){const d=document.createElement('i'),z=4+Math.random()*14;d.className='dot';d.style.cssText=`width:${z}px;height:${z}px;left:${Math.random()*100}%;top:0;background:${['#e9c98a','#ff6f91','#fff1dc'][k%3]};animation-duration:${10+Math.random()*14}s;animation-delay:-${Math.random()*24}s`;document.body.prepend(d)}
function mood(m){$('app').className=m}
function say(text,m=''){
 mood(m);const c=$('cap');c.textContent='';
 text.split(' ').forEach((w,k)=>{const e=document.createElement(k%4===1?'b':'span');e.textContent=w+' ';c.append(e)});
 try{speechSynthesis.cancel();if(voice){const u=new SpeechSynthesisUtterance(text);u.lang='fr-FR';u.rate=m==='angry'?1.15:1;u.pitch=m==='angry'?1.3:1.05;u.onstart=()=>$('app').classList.add('talk');u.onend=()=>$('app').classList.remove('talk');speechSynthesis.speak(u)}}catch(e){}
}
function fail(e){say(e&&e.code==='quota'?'Tu as atteint la limite du jour. Reviens demain.':e&&e.code==='auth'?'Reconnecte-toi.':'Ça n’a pas marché. Vérifie ta connexion et réessaie.')}
const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
async function ai(body){
 const {data}=await db.auth.getSession();
 const r=await fetch('/api/ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?data.session.access_token:'')},body:JSON.stringify(body)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw{code:j.error};
 return j.text;
}
const parse=t=>JSON.parse(t.slice(t.search(/[\[{]/),Math.max(t.lastIndexOf(']'),t.lastIndexOf('}'))+1));
async function toJpeg(f){const b=await createImageBitmap(f),k=Math.min(1,1400/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.75).split(',')[1]}
db.auth.onAuthStateChange((ev,session)=>{const on=!!session;$('login').hidden=on;$('out').hidden=!on;if(!on){$('quiz').hidden=$('end').hidden=true;$('home').hidden=true}else if($('quiz').hidden&&$('end').hidden)$('home').hidden=false});
async function auth(method){const {data,error}=await db.auth[method]({email:$('email').value.trim(),password:$('pass').value});if(error)say('Connexion impossible : '+error.message);else if(!data.session)say('Regarde tes e-mails pour confirmer ton compte.')}
$('signin').onclick=()=>auth('signInWithPassword');
$('signup').onclick=()=>auth('signUp');
$('out').onclick=()=>db.auth.signOut();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js');
say('Envoie ton cours. Et j’espère que tu l’as ouvert au moins une fois !');
$('file').onchange=e=>{files=[...e.target.files];$('names').textContent=files.map(f=>f.name).join(', ');$('go').disabled=!files.length};
$('voice').onclick=()=>{voice=!voice;$('voice').textContent='Voix : '+(voice?'activée':'coupée');try{speechSynthesis.cancel()}catch(e){}};
async function readCourse(){
 let text='',imgs=[];
 for(const f of files){
  if(f.type==='application/pdf'){
   const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;
   for(let p=1;p<=Math.min(pdf.numPages,40);p++){
    const page=await pdf.getPage(p),t=(await page.getTextContent()).items.map(x=>x.str).join(' ');
    if(t.trim().length>80)text+=t+'\n';
    else if(imgs.length<12){const v=page.getViewport({scale:1.6}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;imgs.push(await new Promise(r=>c.toBlob(r,'image/jpeg',.85)))}
   }
  }else imgs.push(f);
 }
 for(const f of imgs.slice(0,12))text+=await ai({action:'transcribe',image:await toJpeg(f)})+'\n';
 return text.slice(0,60000);
}
$('go').onclick=async()=>{
 $('go').disabled=true;level=$('level').value;
 try{
  say('Je lis ton cours. Ne bouge pas, ça peut prendre une minute.');
  course=await readCourse();
  qs=parse(await ai({action:'questions',course,level,n:$('n').value}));
  if(!Array.isArray(qs)||!qs.length)throw{};
  i=0;points=0;weak=[];$('home').hidden=true;$('quiz').hidden=false;ask();
 }catch(e){fail(e);$('go').disabled=false}
};
function lock(b){$('send').disabled=$('idk').disabled=b}
function ask(){tries=0;lock(false);$('send').hidden=$('idk').hidden=$('ans').hidden=false;$('next').hidden=true;$('ans').value='';$('ep').textContent=`Question ${i+1} sur ${qs.length}`;say(qs[i].q)}
async function grade(answer){
 lock(true);const q=qs[i];say('Hmm… laisse-moi voir ça.');
 try{
  const r=parse(await ai({action:'grade',course,level,q:q.q,a:q.a,answer,last:tries>0}));
  const ok=r.correct===true;
  say(String(r.message),ok?'happy':'angry');
  if(ok)points+=tries?.5:1;else tries++;
  if(ok||tries>1){if(!ok||tries)weak.push(q.q);$('send').hidden=$('idk').hidden=$('ans').hidden=true;$('next').hidden=false;$('next').textContent=i+1<qs.length?'Question suivante':'Voir mon résultat'}
  else{lock(false);$('idk').disabled=true;$('ans').value=''}
 }catch(e){fail(e);lock(false)}
}
$('send').onclick=()=>{const a=$('ans').value.trim();if(a)grade(a)};
$('idk').onclick=()=>grade('Je ne sais pas');
$('next').onclick=()=>{if(++i<qs.length)return ask();
 const p=Math.round(points/qs.length*100);$('quiz').hidden=true;$('end').hidden=false;$('ep').textContent='Chapitre terminé';$('score').textContent=p+' %';
 $('bilan').textContent=weak.length?'À revoir : '+weak.join(' / '):'Aucune question à revoir.';
 db.from('results').insert({score:p,weak:weak.join(' / ')}).then(({error})=>error&&console.error(error));
 say(`Ta compréhension est de ${p} pour cent. ${p>=80?'Je suis fière de toi !':p>=50?'C’est pas mal, mais on peut mieux faire.':'On reprend tout depuis zéro !'}`,p>=50?'happy':'angry')};
$('again').onclick=()=>{$('end').hidden=true;$('home').hidden=false;files=[];$('file').value='';$('names').textContent='';$('go').disabled=true;$('ep').textContent='Tata Prof';say('Envoie le prochain chapitre.')};
