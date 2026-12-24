/* IBRA DESIGN – Mise à jour 1 : graphistes, notifications, promotions.
   Fichier additionnel : si update1.sql n'est pas encore installé, le reste du site fonctionne normalement. */
(function(){
var NA="Cette fonction sera disponible après l’installation de update1.sql (voir INSTALLER-MISE-A-JOUR-1.md).";
function miss(e){return e&&/relation|schema cache|does not exist|function|column/i.test(e.message||"")}
function msg(e){return miss(e)?NA:(e&&e.message||String(e))}
var LS=(function(){try{localStorage.setItem("_t","1");localStorage.removeItem("_t");return localStorage}catch(e){var m={};return{getItem:function(k){return m[k]||null},setItem:function(k,v){m[k]=String(v)}}}})();

/* ---- promotions ---- */
window.checkPromo=async function(){var c=$("oPromo").value.trim(),o=$("oPromoMsg");if(!c){o.textContent="";return}
 if(!U){o.textContent="Connectez-vous pour appliquer un code.";return}
 var r=await sb.rpc("check_promo",{p_code:c});if(r.error){o.textContent=msg(r.error);return}
 var p=r.data&&r.data.percent;o.innerHTML=p?'<span class="ok">✓ −'+p+' % sur votre commande</span>':'<span class="ko">Code invalide ou expiré.</span>'};

/* ---- notifications ---- */
async function badge(){var b=$("bd");if(!b)return;if(!U){b.textContent="";return}
 var seen=LS.getItem("ibra_seen");if(!seen){LS.setItem("ibra_seen",new Date().toISOString());b.textContent="";return}
 var r=await sb.from("notifications").select("id",{count:"exact",head:true}).gt("created_at",seen);b.textContent=(!r.error&&r.count)?(r.count>9?"9+":r.count):""}
async function loadNotifs(){var o=$("nList");if(!U){o.innerHTML='<div class="card">Connectez-vous pour voir vos notifications.<br><button class="btn" onclick="go(\'compte\')">Se connecter</button></div>';return}
 var r=await sb.from("notifications").select("*").order("created_at",{ascending:false}).limit(50);
 if(r.error){o.innerHTML='<p class="mut">'+esc(msg(r.error))+'</p>';return}
 o.innerHTML=(r.data.length?r.data.map(function(n){return'<div class="card"><b>'+esc(n.title)+'</b><br>'+esc(n.body)+'<br><small class="mut">'+new Date(n.created_at).toLocaleString("fr-FR")+'</small></div>'}).join(""):'<p class="mut">Aucune notification.</p>');
 LS.setItem("ibra_seen",new Date().toISOString());$("bd").textContent=""}

/* ---- graphistes ---- */
var ME=null;
function safeName(n){return n.replace(/[^\w.\-]+/g,"_").slice(-60)}
async function loadDesigners(){var o=$("dList");
 var r=await sb.from("designers").select("*,portfolio(*)").eq("approved",true).order("created_at");
 if(r.error){o.innerHTML='<p class="mut">'+esc(msg(r.error))+'</p>';$("dMe").innerHTML="";return}
 o.innerHTML=r.data.length?r.data.map(function(d){var im=(d.portfolio||[]).slice(0,6).map(function(p){return'<img loading="lazy" src="'+esc(p.image_url)+'" alt="'+esc(p.title)+'" style="width:31%;aspect-ratio:1;object-fit:cover;border-radius:12px;margin:1%">'}).join("");
  return'<div class="card"><b>'+esc(d.name)+'</b> <span class="pr">'+esc(d.specialty||"Graphiste")+'</span><p>'+esc(d.bio)+'</p><div>'+im+'</div>'+(d.whatsapp?'<a class="btn g" target="_blank" rel="noopener" href="'+wa("Bonjour, je souhaite travailler avec "+d.name+" (IBRA DESIGN).")+'">💬 Contacter</a>':'')+'</div>'}).join(""):'<p class="mut">Les graphistes arrivent bientôt.</p>';
 await myDesigner()}
async function myDesigner(){var o=$("dMe");if(!U){o.innerHTML='<div class="card">Connectez-vous pour devenir graphiste ou gérer votre portfolio.<br><button class="btn" onclick="go(\'compte\')">Se connecter</button></div>';return}
 var r=await sb.from("designers").select("*,portfolio(*)").eq("user_id",U.id).maybeSingle();ME=r.data||null;
 var d=ME||{},pf=(d.portfolio||[]).map(function(p){return'<div style="display:inline-block;width:31%;margin:1%;vertical-align:top"><img src="'+esc(p.image_url)+'" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px"><button class="btn k" style="padding:4px 10px;font-size:12px" onclick="delPf(\''+p.id+'\')">Retirer</button></div>'}).join("");
 o.innerHTML='<div class="card"><h3>Mon profil graphiste</h3>'+(ME?'<p><span class="pr">'+(d.approved?"Profil approuvé ✓":"En attente d’approbation")+'</span></p>':'<p class="mut">Remplissez ce formulaire. Votre profil sera visible après validation par IBRA DESIGN.</p>')+
 '<label>Nom d’artiste</label><input id="dN" value="'+esc(d.name)+'"><label>Spécialité</label><input id="dS" value="'+esc(d.specialty)+'" placeholder="Affiches, logos, mariages…"><label>Présentation</label><textarea id="dB" rows="3">'+esc(d.bio)+'</textarea><label>WhatsApp (international, ex. 22370000000)</label><input id="dW" inputmode="tel" value="'+esc(d.whatsapp)+'">'+
 '<p><button class="btn" onclick="saveDesigner()">'+(ME?"Mettre à jour":"Envoyer ma candidature")+'</button></p>'+
 (ME?'<h3>Mon portfolio</h3><div>'+pf+'</div><label>Ajouter une création (image, 5 Mo max)</label><input type="file" id="dF" accept="image/*"><input id="dT" placeholder="Titre"><p><button class="btn k" onclick="addPf()">Ajouter</button></p>':'')+'</div>'}
window.saveDesigner=async function(){if(!need())return;var v={name:$("dN").value.trim(),specialty:$("dS").value.trim(),bio:$("dB").value.trim(),whatsapp:$("dW").value.replace(/\D/g,"")};if(!v.name)return alert("Indiquez votre nom d’artiste.");
 var r=ME?await sb.from("designers").update(v).eq("user_id",U.id):await sb.from("designers").insert(v);if(r.error)return alert(msg(r.error));alert("Profil enregistré.");loadDesigners()};
window.addPf=async function(){var f=$("dF").files[0];if(!ME||!f)return alert("Choisissez une image.");if(f.size>5242880)return alert("Image trop lourde (5 Mo max).");
 var p=U.id+"/"+Date.now()+"-"+safeName(f.name),u=await sb.storage.from("portfolio").upload(p,f);if(u.error)return alert(msg(u.error));
 var url=sb.storage.from("portfolio").getPublicUrl(p).data.publicUrl,r=await sb.from("portfolio").insert({designer_id:ME.id,title:$("dT").value.trim(),image_url:url});if(r.error)return alert(msg(r.error));loadDesigners()};
window.delPf=async function(id){if(!confirm("Retirer cette création ?"))return;var r=await sb.from("portfolio").delete().eq("id",id);if(r.error)return alert(msg(r.error));loadDesigners()};

window.onGo=function(id){if(id==="graphistes")loadDesigners();if(id==="notifs")loadNotifs()};
sb.auth.onAuthStateChange(function(){setTimeout(badge,600)});setTimeout(badge,1500);setInterval(badge,60000);
window.onGo(location.hash.slice(1));
})();
