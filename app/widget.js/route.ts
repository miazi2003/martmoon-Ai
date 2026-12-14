export async function GET() {
  const script =
    "(function(){var s=document.currentScript;if(!s)return;var id=s.dataset.websiteId,t=s.dataset.token,base=new URL(s.src).origin;if(!id||!t)return;var host=document.createElement('div'),root=host.attachShadow({mode:'open'});root.innerHTML=\"<style>*{box-sizing:border-box;font-family:Arial,sans-serif}.w{position:fixed;right:20px;bottom:20px;z-index:2147483647}.b{width:56px;height:56px;border:0;border-radius:50%;background:#e2673e;color:white;font-size:22px;cursor:pointer}.p{display:none;width:350px;height:480px;margin-bottom:12px;background:#fff;border:1px solid #e5e7e5;border-radius:14px;box-shadow:0 16px 50px #0002;overflow:hidden}.p.o{display:flex;flex-direction:column}.h{padding:16px;background:#18221f;color:#fff}.m{flex:1;padding:14px;overflow:auto;background:#f7f8f6}.x{max-width:85%;padding:10px 12px;border-radius:12px;margin:8px 0;font-size:14px;line-height:1.4;white-space:pre-wrap}.u{margin-left:auto;background:#e2673e;color:#fff}.a{background:#fff;color:#18221f;border:1px solid #e6e9e6}.f{display:flex;padding:10px;border-top:1px solid #e5e7e5;gap:8px}.i{flex:1;border:1px solid #d9ded9;border-radius:8px;padding:10px}.send{border:0;border-radius:8px;background:#317267;color:#fff;padding:0 13px}@media(max-width:480px){.p{position:fixed;inset:10px 10px 80px;width:auto;height:auto}.w{right:16px;bottom:16px}}</style><div class='w'><div class='p'><div class='h'><strong>Ask us anything</strong></div><div class='m'></div><form class='f'><input class='i' maxlength='2000' placeholder='Ask a question...' required><button class='send'>→</button></form></div><button class='b'>✦</button></div>\";document.body.appendChild(host);var p=root.querySelector('.p'),m=root.querySelector('.m'),i=root.querySelector('.i'),f=root.querySelector('.f'),cid=null;root.querySelector('.b').onclick=function(){p.classList.toggle('o')};function add(text,kind,sources){var e=document.createElement('div');e.className='x '+kind;e.textContent=text;if(sources&&sources.length){var z=document.createElement('small');z.textContent='Sources: '+sources.join(', ');e.appendChild(z)}m.appendChild(e);m.scrollTop=m.scrollHeight}f.onsubmit=async function(e){e.preventDefault();var q=i.value.trim();if(!q)return;add(q,'u');i.value='';var wait=document.createElement('div');wait.className='x a';wait.textContent='Thinking...';m.appendChild(wait);try{var r=await fetch(base+'/api/widget/'+encodeURIComponent(id)+'/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Widget-Token':t},body:JSON.stringify({question:q,conversationId:cid})}),d=await r.json();wait.remove();if(!r.ok)throw Error();cid=d.conversationId;add(d.answer,'a',d.sources)}catch(err){wait.textContent='Sorry, I could not answer. Please try again.'}}})();";
  const debugScript = script
    .replace("<button class='send'>", "<button type='submit' class='send'>")
    .replace(
      "f.onsubmit=async function(e){e.preventDefault();var q=i.value.trim();if(!q)return;",
      "f.onsubmit=async function(e){e.preventDefault();console.log('[widget] form submit event triggered');var q=i.value.trim();if(!q){add('Please enter a message.','a');console.log('[widget] empty message');return}console.log('[widget] non-empty message received');",
    )
    .replace(
      "try{var r=await fetch(",
      "try{console.log('[widget] before fetch request');var r=await fetch(",
    )
    .replace(
      "body:JSON.stringify({question:q,conversationId:cid})",
      "body:JSON.stringify({question:q,...(cid?{conversationId:cid}: {})})",
    )
    .replace(
      "if(sources&&sources.length){var z=document.createElement('small');z.textContent='Sources: '+sources.join(', ');e.appendChild(z)}",
      "",
    )
    .replace(
      "}),d=await r.json();",
      "});console.log('[widget] fetch response status',r.status);var d=await r.json();",
    )
    .replace(
      "catch(err){wait.textContent=",
      "catch(err){console.error('[widget] fetch error',err);wait.textContent=",
    );

  const polishedScript = debugScript
    .replace("var q=i.value.trim();", "if(f.dataset.pending)return;var q=i.value.trim();")
    .replace("add(q,'u');", "f.dataset.pending='true';var send=f.querySelector('button');send.disabled=true;i.disabled=true;send.textContent='…';f.setAttribute('aria-busy','true');add(q,'u');")
    .replace("wait.textContent='Thinking...';", "wait.textContent='Thinking…';wait.setAttribute('role','status');")
    .replace("wait.remove();if(!r.ok)throw Error();", "if(!r.ok)throw Error();wait.remove();")
    .replace("Please try again.'}}", "Please try again.';i.value=q;}finally{delete f.dataset.pending;send.disabled=false;i.disabled=false;send.textContent='→';f.setAttribute('aria-busy','false');i.focus();}}")
    .replace("</style>", ".send:disabled{opacity:.55;cursor:wait}.x{animation:message-in .18s ease-out}@keyframes message-in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}@media(prefers-reduced-motion:reduce){.x{animation:none}}</style>");
  return new Response(polishedScript, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
