const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],main=$('main'),modal=$('dialog'),calm=matchMedia('(prefers-reduced-motion: reduce)')
const paths={search:'M17 17l5 5 M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0',heart:'M12 21 3 12C-3 4 7 0 12 7 17 0 27 4 21 12Z',user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0',bag:'M4 7h16l1 14H3L4 7 M8 9V6a4 4 0 1 1 8 0v3',menu:'M2 5h20M2 12h20M2 19h20',box:'M12 2 2 7v10l10 5 10-5V7L12 2 M2 7l10 5 10-5 M12 12v10 M7 4.5l10 5',leaf:'M4 20 16 8M6 18C-2 4 16 7 21 2c0 13-2 20-15 16',pin:'M12 22S4 15 4 10a8 8 0 1 1 16 0c0 5-8 12-8 12M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',doc:'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4',arrow:'M3 12h18m-7-7 7 7-7 7'}
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`
all('.actions>*').forEach((a,i)=>a.innerHTML=icon(['search','heart','user','bag','menu'][i])+(i===3?'<b id="count">0</b>':''))
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const read=()=>JSON.parse(localStorage.atelier||'{}')
let state={cookbook:[],recent:[],inbox:[],cart:{},saved:[],quotes:[],stock:{},recipes:{},info:{},...read()},products=[],draft={},timer,observer,route,cat='All spices'
function persist(){localStorage.atelier=JSON.stringify(state);badge()}
function badge(){let n=Object.values(state.cart).reduce((a,b)=>a+b,0);$('#count').textContent=n;$('.actions a').classList.toggle('liked',!!state.saved.length)}
const cats=['Ground Spices','Whole Spices','Dry Chilli'],names=['Ground spices','Whole spices','Dry chillies']
const product=id=>products.find(p=>p.id===id),size=p=>state.stock[p.id]?.size||p.size,available=p=>state.stock[p.id]?.status||'Confirm with seller'
const img=(p,big=false)=>`<img alt="${big?p.name:''}" ${big?'':'loading="lazy"'} src="images/${p.id}${big?1080:480}.webp" ${big?'':'srcset="images/'+p.id+'480.webp 480w, images/'+p.id+'1080.webp 1080w" sizes="(max-width:650px) 44vw, 330px"'}>`
const categories=()=>cats.map((v,i)=>`<a href="#category-${i}"><span class="circle c${i}"></span>${names[i]}</a>`).join('')
$('#menu').innerHTML=`<div class="wrap"><div class="links"><a href="#products">All spices →</a><a href="#saved">Wishlist</a><a href="#account">My quotes</a><div class="mobile"><a href="#bulk">Bulk orders</a><a href="#recipes">Recipes</a><a href="#about">Our story</a><a href="#contact">Contact</a></div></div>${categories()}</div>`
const dishes=[['Dal tadka','Simmer a cup of rinsed lentils with three cups of water and half a teaspoon of turmeric until soft. Season with salt. Heat a tablespoon of ghee, toast a teaspoon of cumin seeds and a whole dry chilli, then pour over the dal.','turmeric','35 min'],['Jeera aloo','Boil four potatoes until tender, peel and cube. Toast a teaspoon of cumin seeds in hot oil. Add the potatoes, a pinch of turmeric and salt. Toss until golden and finish with coriander.','seeds','25 min'],['Cucumber raita','Grate a cucumber and press out the extra water. Whisk a cup of plain yoghurt. Fold in the cucumber, half a teaspoon of roasted cumin powder, mint and a pinch of salt. Serve chilled.','cumin','10 min']]
const dish=i=>state.recipes[i]||book[i][5]
const slides=[['A touch of','gold.','Ground turmeric, chilli and cumin for everyday cooking.'],['A fragrant','tadka.','Cumin seeds, whole spices and a pinch of Guntur chilli.'],['Turn up','the heat.','Explore Teja Yellow, Teja Green and Regular whole dry chillies.']]
const slide=i=>`<h1>${slides[i][0]}<br><em>${slides[i][1]}</em></h1><p>${slides[i][2]}</p>`
const cta=(to,label)=>`<a class="cta" href="#${to}">${label} ${icon('arrow')}</a>`
const heading=(tag,title)=>`<small>${tag}</small><h2>${title}</h2>`
const hero=()=>`<section class="hero"><video muted playsinline loop preload="none" poster="images/motion-poster.webp" aria-label="Maharaja ground spices, whole spices and dry chillies"></video>
<div class="wrap"><div class="heroText"><small>Maharaja Masala</small><div id="copy">${slide(0)}</div><div class="pair">${cta('products','Shop spices')}<a href="#bulk" class="line">Bulk orders</a></div></div>
<div class="controls"><div class="progress">${slides.map((s,i)=>`<button data-do="scene" data-id="${i}" aria-label="${s[0]} ${s[1]}"><i></i></button>`).join('')}</div><button data-do="play" aria-label="Play film">▶</button></div></div></section>
<div class="wrap benefits">${[['leaf','Whole & ground','Nine spices to explore'],['pin','Packed in Assam','Silchar, Cachar'],['box','Packs up to 10 kg','For home and trade'],['doc','One mixed quote','Choose any combination']].map(([k,t,p])=>`<div>${icon(k)}<div><b>${t}</b><span>${p}</span></div></div>`).join('')}</div>`
let switchFilm
const phoneFilm=matchMedia('(max-width:760px)')
phoneFilm.addEventListener('change',()=>switchFilm?.())
function startFilm(){
 const v=$('video'),btn=$('[data-do=play]'),dots=all('.progress i')
 let paused=calm.matches||navigator.connection?.saveData||/2g/.test(navigator.connection?.effectiveType||''),last=0
 v.muted=true;if(innerWidth<761)v.poster='images/mob-cover.webp'
 const load=()=>{if(!v.src)v.src=innerWidth<761?'images/spices-mobile.mp4':'images/spices-film.mp4'}
 switchFilm=()=>{
 if(!v.isConnected)return
 v.poster=phoneFilm.matches?'images/mob-cover.webp':'images/motion-poster.webp'
 if(!v.src)return
 const prev=v.currentTime,playing=!v.paused
 v.src=phoneFilm.matches?'images/spices-mobile.mp4':'images/spices-film.mp4'
 v.currentTime=prev
 if(playing&&!paused)v.play().catch(()=>{})
 }
 const play=()=>{load();v.play().catch(()=>{})}
 btn.onclick=()=>{paused=!v.paused;if(paused)v.pause();else play()}
 v.onplay=v.onpause=()=>{btn.textContent=v.paused?'▶':'Ⅱ';btn.setAttribute('aria-label',v.paused?'Play film':'Pause film')}
 function sync(t){
 let i=Math.min(2,Math.floor(t/6))
 if(last!==i){last=i;$('#copy').innerHTML=slide(i);if(!calm.matches)$('#copy').animate([{opacity:.25,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:350})}
 dots.forEach((d,n)=>d.style.setProperty('--fill',Math.min(1,Math.max(0,t/6-n))))
 }
 function tick(_,frame){if(!v.isConnected)return;sync(frame.mediaTime);v.requestVideoFrameCallback(tick)}
 if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(tick);else v.ontimeupdate=()=>sync(v.currentTime)
 dots.forEach((d,i)=>d.parentNode.onclick=()=>{load();v.currentTime=i*6+.68;sync(v.currentTime);if(!paused)play()})
 observer=new IntersectionObserver(([e])=>{if(!e.isIntersecting)v.pause();else if(!paused)play()});observer.observe(v)
}
const fav=p=>`<button class="fav" data-do="fav" data-id="${p.id}" aria-label="Save ${p.name}" aria-pressed="${state.saved.includes(p.id)}">${icon('heart')}</button>`
const step=(p,q,mode='qty')=>`<div class="step"><button data-do="${mode}" data-id="${p.id}" data-val="-1" aria-label="Decrease ${p.name}">−</button><b>${q}</b><button data-do="${mode}" data-id="${p.id}" data-val="1" aria-label="Increase ${p.name}">+</button></div>`
const buy=p=>`<div class="buy">${step(p,draft[p.id]||1)}<button class="add" data-do="add" data-id="${p.id}" ${available(p)==='Unavailable'?'disabled':''}>${available(p)==='Unavailable'?'Unavailable':'Add to quote'}</button></div>`
const card=p=>`<article class="card">${fav(p)}<a href="#item-${p.id}"><div class="photo">${img(p)}</div><h3>${p.name}</h3><div class="desc">${p.category} · ${esc(size(p))}</div>${available(p)==='In stock'?'<span class="stock">In stock</span>':''}</a>${buy(p)}</article>`
const grid=list=>`<div class="grid">${list.map(card).join('')||'<p>No spices here yet.</p>'}</div>`
const list=()=>`<div class="filters">${['All spices',...cats].map(c=>`<button data-do="filter" aria-pressed="${cat===c}">${c}</button>`).join('')}</div>${grid(products.filter(p=>cat==='All spices'||p.category===cat))}`
const collection=()=>`<section class="wrap section center" id="products">${heading('Shop Maharaja','The spice collection')}<div id="listing">${list()}</div></section>`
const banner=(name,tag,title,text,to,label)=>`<section class="banner ${name}"><div class="wrap">${heading(tag,title)}<p>${text}</p>${cta(to,label)}</div></section>`
const story=()=>banner('story','Our story','Rooted in Assam.<br><em>Made for Indian kitchens.</em>','Our story begins on Kathal Road in Silchar, with the familiar crackle of cumin in hot oil.','about','Discover our story')
const trade=()=>banner('trade','For shops & restaurants','Buying in <em>bulk?</em>','Mix whole spices, powders and dry chillies in one request. Choose your pack quantities and ask for delivery pricing.','bulk','Request wholesale pricing')
const kitchen=()=>banner("kitchen","Recipe of the day","A spoonful of <em>tadka.</em>","Finish a bowl of golden dal with cumin, whole chillies and hot ghee.","recipe-0","Cook dal tadka")
const recipes=()=>`<section class="wrap section center" id="recipes">${heading('From our kitchen','Cook with Maharaja')}<div class="grid recipes">${dishes.map(([n,_,id,time],i)=>`<a href="#recipe-${i}"><div class="food" style="--pos:${i*50}%"></div><h3>${n}</h3><span>${time} · View recipe →</span></a>`).join('')}</div></section>`
const faq=()=>`<section class="wrap section faq" id="faq">${heading('Ordering & delivery','Common questions')}${[['Can I mix spices in a quote?','Yes. Add any combination of products and specify the number of packs for each.'],['Which packs can I order?','Pack sizes range from 100 g to 10 kg. Ask the seller for sizes marked on request.'],['How much does delivery cost?',state.info.area||'Share your city and PIN code. The seller confirms coverage, freight and timing before you commit.'],['Do I need to sign in or pay?','No. You can prepare a quote as a guest. Requesting a price does not place a paid order.']].map(([t,s])=>`<details><summary>${t}</summary><p>${esc(s)}</p></details>`).join('')}</section>`
const feedback=()=>state.quotes.filter(q=>q.status==='Completed'&&q.review).map(q=>'<blockquote><b>Demo order · '+q.rating+'/5</b><p>'+esc(q.review)+'</p></blockquote>').join('')||'<p>Verified customer reviews will appear here after completed orders.</p>'
const home=()=>hero()+`<section class="wrap section center"><h2>Shop by category</h2><div class="cats">${categories()}</div></section><section class="wrap section featured"><div class="row">${heading('Kitchen essentials','Featured spices')}<a class="line" href="#products">View all →</a></div>${grid(['turmeric','seeds','teja-green'].map(product))}</section>`+story()+collection()+trade()+recipes()+kitchen()+`<section class="reviews center">${heading('Customer reviews','From your kitchen')}${feedback()}</section>`+faq()
const page=(tag,title,body)=>`<section class="wrap section page"><a class="back" href="#home">← Home</a>${heading(tag,title)}${body}</section>`
const item=p=>`<section class="wrap section"><a class="back" href="#products">← All spices</a><div class="split"><button class="large" data-do="zoom" data-id="${p.id}" aria-label="Enlarge packet">${img(p,true)}</button><div><small>${p.category}</small><div class="row"><h2>${p.name}</h2>${fav(p)}</div><p>${p.description}</p><b>${esc(size(p))}</b> · ${esc(available(p))}<p>Price and delivery confirmed by quote.</p>${buy(p)}<details open><summary>Storage</summary><p>Keep sealed in a cool, dry place away from direct sunlight. Follow the pack instructions.</p></details><details><summary>Ingredients & pack information</summary><p>${esc(state.stock[p.id]?.ingredients||'Check the physical label with the seller for ingredients and allergens before ordering. Packet artwork is illustrative.')}</p></details></div></div></section>${trade()}`
const lines=()=>products.filter(p=>state.cart[p.id]).map(p=>`<div class="lineitem">${img(p)}<div><a href="#item-${p.id}"><b>${p.name}</b></a><div>${esc(size(p))}</div>${step(p,state.cart[p.id],'bagqty')}</div><button data-do="remove" data-id="${p.id}" aria-label="Remove ${p.name}">×</button></div>`).join('')
const notice='<p class="note">Local demo · Use sample details only. No request, payment or message is sent.</p>'
const input=(name,label,value='',attrs='')=>`<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
const checkout=()=>page('Wholesale enquiry','Review your quote',lines()?`<div class="split"><div>${lines()}<p>Product prices and delivery charges are confirmed separately.</p><a class="line" href="#products">Continue shopping</a></div><form id="quote"><h3>Delivery details</h3>${notice}${input('customer','Name','','required minlength="2" maxlength="80"')}${input('phone','Mobile number','','type="tel" pattern="[6-9][0-9]{9}" required placeholder="10-digit Indian mobile number"')}${input('city','City','','required maxlength="80"')}${input('pin','PIN code (optional)','','pattern="[1-9][0-9]{5}" inputmode="numeric"')}<button class="cta">Create demo quote →</button></form></div>`:'<p>Your quote bag is empty.</p>'+cta('products','Find spices'))
const statusList=['Received','Reviewing','Priced','Completed','Closed']
const historyList=(admin=false)=>state.quotes.map(q=>`<div class="record"><div class="row"><b>${q.id}</b><span>${q.date} · ${q.status}</span></div><p>${esc(q.items)}</p>${q.price?'<strong>Seller estimate ₹'+esc(q.price)+'</strong>':''}${!admin&&q.status==='Completed'?`<form data-feedback="${q.id}"><label>Rate your demo order<select name="rating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label><label>Demo review · shown only in this browser<textarea name="review" maxlength="350" required>${esc(q.review)}</textarea></label><button class="cta">Save demo review</button></form>`:''}${admin?`<form class="inline" data-order="${q.id}"><label>Status<select name="status">${statusList.map(s=>'<option '+(s===q.status?'selected':'')+'>'+s+'</option>').join('')}</select></label>${input('price','Estimate incl. delivery (₹)',q.price,'type="number" min="1"')}<button class="cta">Update</button></form>`:''}</div>`).join('')||'<p>No quote requests yet.</p>'
const account=()=>page('My account',state.member?'Welcome, demo buyer':'Your quotes',`<p>Your saved products and quote history stay in this browser. Google sign-in is reserved for the connected storefront.</p><div class="pair"><button class="cta" data-do="login">${state.member?'Leave demo account':'Try demo account'}</button><a class="line" href="#saved">Wishlist (${state.saved.length})</a></div><h3>Quote history</h3>${historyList()}${cta('products','Browse spices')}`)
const admin=()=>page('Seller demo','Seller dashboard',notice+`<div class="metrics"><b>${state.quotes.filter(q=>q.status==='Received').length} new ${state.quotes.filter(q=>q.status==="Received").length===1?"enquiry":"enquiries"}</b><b>${state.quotes.length} total ${state.quotes.length===1?"quote":"quotes"}</b><b>${products.length} products</b></div><details open><summary>Quote inbox</summary>${historyList(true)}</details><details><summary>Products & inventory</summary>${products.map(p=>`<form class="record" data-stock="${p.id}"><h3>${p.name}</h3><div class="inline">${input('size','Pack weight',size(p),'required')}<label>Stock<select name="status">${['Confirm with seller','In stock','Unavailable'].map(s=>'<option '+(s===available(p)?'selected':'')+'>'+s+'</option>').join('')}</select></label>${input('ingredients','Ingredients',state.stock[p.id]?.ingredients)}<button class="cta">Save</button></div></form>`).join('')}</details><details><summary>Recipes</summary>${book.map(([name],i)=>`<form data-recipe="${i}"><label>${name}<textarea name="method" required>${esc(dish(i))}</textarea></label><button class="cta">Save recipe</button></form>`).join('')}</details><details><summary>Business information</summary><form id="info">${input('phone','WhatsApp number with country code',state.info.phone,'pattern="[0-9]{10,15}"')}${input('area','Delivery areas and timing',state.info.area)}${input('license','FSSAI registration',state.info.license)}<button class="cta">Save details</button></form></details><button class="line" data-do="clear">Reset demo data</button>`)
const pages={
 home,products:collection,recipes:()=>kitchen()+recipes(),faq,account,cart:checkout,admin,
 saved:()=>page('Wishlist','Saved spices',state.saved.length?grid(products.filter(p=>state.saved.includes(p.id))):'<p>Tap the heart on a packet to save it here.</p>'+cta('products','Explore spices')),
 about:originPage,
 bulk:()=>trade().replace('href="#bulk"','href="#products"')+page('Wholesale','How to request pricing','<div class="grid steps"><div><small>01</small><h3>Pick your spices</h3><p>Combine powders, whole spices and chillies.</p></div><div><small>02</small><h3>Choose quantities</h3><p>Set the number of packs for each product.</p></div><div><small>03</small><h3>Review your quote</h3><p>Share your city for delivery pricing and track your enquiry.</p></div></div>'+cta(lines()?'cart':'products',lines()?'Review quote':'Choose spices'))+faq(),
 contact:contactPage,
 privacy:()=>page('Preview policy','Privacy','<p>This preview saves product selections, wishlist, demo quotes and seller edits locally on your device. Enquiry contact fields are discarded. Saved profile details remain in this browser until reset. No Google account is connected. Reset preview data to clear your history.</p><button class="line" data-do="clear">Reset demo data</button>'),
 terms:()=>page('Preview terms','Terms of use','<p>This is a design preview. Product mockups, availability and estimates are illustrative. A quote is not a purchase or a payment. Confirm packaging, ingredients, delivery and final pricing with the seller before ordering.</p>')
}
function menu(open){$('#menu').hidden=!open;all('[data-do=menu]').forEach(b=>b.setAttribute('aria-expanded',open))}
function show(title,content,drawer=false){
 modal.classList.toggle('drawer',drawer);$('#panel').innerHTML='<h2 id="dt">'+title+'</h2>'+content
 if(!modal.open)modal.showModal();modal.scrollTop=0;$('#panel input')?.focus()
}
function bag(){show('Your quote bag',lines()?lines()+'<p>Pricing and delivery confirmed by the seller.</p>'+cta('cart','Review request'):'<p>Your bag is empty.</p>'+cta('products','Choose spices'),true)}
function toast(message){clearTimeout(timer);$('#toast').innerHTML=message;$('#toast').classList.add('visible');timer=setTimeout(()=>$('#toast').classList.remove('visible'),3200)}
function results(value){let s=value.toLowerCase().trim();$('#results').innerHTML=products.filter(p=>[p.name,p.category,size(p),p.description].join(' ').toLowerCase().includes(s)).map(p=>`<a class="result" href="#item-${p.id}">${img(p)}${p.name} →</a>`).join('')||'<p>No matches. Try “cumin” or “chilli”.</p>'}
function render(){
 observer?.disconnect();$('video')?.pause();modal.close();menu(false);draft={};route=location.hash.slice(1)||'home';cat='All spices'
 let html
 if(route.startsWith('item-')&&product(route.slice(5)))html=detail(product(route.slice(5)))
 else if(/^recipe-([0-9]|1[01])$/.test(route))html=cook(Number(route.slice(7)))
 else if(/^category-[012]$/.test(route)){cat=cats[+route.at(-1)];html=collection()}
 else html=(Object.hasOwn(pages,route)?pages[route]:home)()
 main.dataset.view=route;main.innerHTML=html;badge();if($('video'))startFilm()
 document.title=(route==='home'?'Spices from Silchar':route==='about'?'Our story · Silchar, Assam':route==='contact'?'Contact · Opposite Goshala, Kathal Road':$('main h1,main h2')?.innerText.replace(/\s+/g,' ')||'Shop')+' | Maharaja Masala'
 all('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+route))
 $('nav button').classList.toggle('active',/^(products|category|item)/.test(route))
 window.scrollTo(0,0);main.focus({preventScroll:true})
 reveal.disconnect();ready();if(!calm.matches){main.animate([{opacity:.6},{opacity:1}],{duration:240});all('.card,.steps>div,.recipes a,.banner .wrap').forEach(el=>reveal.observe(el))}
}
const reveal=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){reveal.unobserve(e.target);e.target.animate([{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}],{duration:450,easing:'ease-out'})}}))
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)})
document.addEventListener('click',e=>{
 let b=e.target.closest('button,a'),act=b?.dataset.do,id=b?.dataset.id,p=product(id)
 if(act!=='menu'&&!e.target.closest('#menu'))menu(false)
 if(b?.classList.contains('illustration'))return; if(e.target===modal){modal.close();return}
 if(!b)return
 if(b.hash==="#main"){e.preventDefault();main.focus();return}if(b.hash){modal.close();menu(false);if(location.hash===b.hash){e.preventDefault();render()}return}
 switch(act){
 case 'menu':expand(b);break
 case 'close':modal.close();break
 case 'bag':bag();break
 case 'zoom':show(p.name,img(p,true));break
 case 'search':show('Search spices','<input id="query" aria-label="Search by spice or size" placeholder="Try cumin or 10 kg"><div id="results"></div>');results('');$('#query').oninput=e=>results(e.target.value);break
 case 'filter':cat=b.textContent;$('#listing').innerHTML=list();$('#listing [aria-pressed=true]').focus({preventScroll:true});break
 case 'fav':state.saved=state.saved.includes(id)?state.saved.filter(x=>x!==id):[...state.saved,id];persist();all('.fav[data-id="'+id+'"]').forEach(el=>el.setAttribute('aria-pressed',state.saved.includes(id)));if(route==='saved')render();break
 case 'qty':draft[id]=Math.max(1,Math.min(999,(draft[id]||1)+Number(b.dataset.val)));all('[data-do=qty][data-id="'+id+'"]').forEach(el=>el.parentNode.querySelector('b').textContent=draft[id]);break
 case 'add':state.cart[id]=Math.min(999,(state.cart[id]||0)+(draft[id]||1));persist();if(!calm.matches)$('#count').animate([{transform:'scale(1.6)'},{transform:'scale(1)'}],{duration:340});toast(p.name+' added · <button data-do="bag">View bag →</button>');break
 case 'bagqty':case 'remove':{
 let q=state.cart[id]+Number(b.dataset.val)
 if(q>0)state.cart[id]=Math.min(999,q);else delete state.cart[id]
 persist();if(route==='cart'){if(q>0){all('[data-do=bagqty][data-id="'+id+'"]').forEach(el=>el.parentNode.querySelector('b').textContent=state.cart[id])}else if(lines())$('main [data-do=remove][data-id="'+id+'"]').closest('.lineitem').remove();else render()}
 if(modal.open){let y=modal.scrollTop;bag();modal.scrollTop=y;$('#panel [data-id="'+id+'"][data-val="'+b.dataset.val+'"]')?.focus({preventScroll:true})}break}
 case 'login':state.member=!state.member;persist();render();break
 case 'clear':show('Reset this preview?','<p>This clears your local quote history, saved products and seller edits.</p><button class="cta" data-do="reset">Clear demo data</button>');break
 case 'reset':localStorage.removeItem('atelier');location.reload()
 }
})
document.addEventListener('submit',e=>{
 e.preventDefault();let f=e.target,d=Object.fromEntries(new FormData(f))
 if(f.id==='quote'){
 if(products.some(p=>state.cart[p.id]&&available(p)==='Unavailable'))return toast('Remove unavailable products first.')
 let id='MM-'+(1001+state.quotes.length)
 state.quotes.unshift({id,packs:{...state.cart},date:new Date().toLocaleDateString('en-IN'),status:'Received',items:products.filter(p=>state.cart[p.id]).map(p=>p.name+' × '+state.cart[p.id]+' ('+size(p)+')').join(', ')})
 state.cart={};persist();location.hash='account';toast(id+' saved to the demo inbox');return
 }
 if(f.id==='info')state.info=d
 if(f.dataset.stock)state.stock[f.dataset.stock]=d
 if(f.dataset.recipe)state.recipes[f.dataset.recipe]=d.method
 if(f.dataset.feedback)Object.assign(state.quotes.find(q=>q.id===f.dataset.feedback),d)
 if(f.dataset.order){Object.assign(state.quotes.find(q=>q.id===f.dataset.order),d);render()}
 persist();toast('Saved in this browser')
})
window.onstorage=()=>{if(localStorage.atelier){state=read();badge();if(['admin','account'].includes(route))render();toast('Demo inbox updated')}}
window.onhashchange=render
const book=[
['Dal tadka','Dinner',35,'turmeric seeds dry-chilli','0.75 cup red lentils|2.5 cups water|0.5 tsp turmeric|1 tbsp ghee|1 tsp cumin seeds|1 dried chilli','Rinse the lentils until the water runs clear.|Simmer with water and turmeric for 20–25 minutes until soft. Season with salt.|Warm the ghee, briefly toast the cumin and dried chilli, then pour over the dal.'],
['Jeera aloo','Lunch',25,'seeds turmeric','3 potatoes|1 tbsp oil|1 tsp cumin seeds|0.5 tsp turmeric','Boil the potatoes until tender. Cool, peel and cube.|Heat the oil and let the cumin crackle. Stir in turmeric.|Toss in the potatoes with salt and cook until the edges turn crisp.'],
['Cucumber raita','Lunch',10,'cumin','1 cucumber|1 cup plain yoghurt|0.5 tsp cumin powder|1 tbsp mint leaves','Grate the cucumber and gently squeeze out excess water.|Whisk yoghurt with cumin and a pinch of salt.|Fold in cucumber and chopped mint. Serve chilled.'],
['Aloo pitika','Lunch',25,'dry-chilli','3 potatoes|1 tbsp mustard oil|0.5 onion|1 dried chilli|1 tbsp coriander','Boil potatoes until tender. Peel and mash while warm.|Toast the dried chilli in a dry pan and crumble it.|Mix with finely chopped onion, chilli, mustard oil, coriander and salt. Serve with rice.'],
['Turmeric poha','Breakfast',15,'turmeric seeds','1.5 cups thick poha|0.5 tsp turmeric|1 tsp cumin seeds|2 tbsp peanuts|1 tbsp oil|0.5 lemon','Rinse the poha briefly and drain.|Toast peanuts and cumin in hot oil. Stir in turmeric.|Fold in poha, salt and a splash of water. Cover for 3 minutes and finish with lemon.'],
['Besan chilla','Breakfast',20,'chilli cumin','1 cup gram flour|0.75 cup water|0.5 tsp chilli powder|0.5 tsp cumin powder|2 tsp oil','Whisk flour with water, spices and salt into a smooth batter.|Brush a hot pan with oil and spread a thin ladle of batter.|Cook both sides until golden and cooked through. Repeat with the remaining batter.'],
['Tomato tenga','Dinner',35,'turmeric dry-chilli','3 tomatoes|2 cups diced bottle gourd|0.5 tsp turmeric|1 dried chilli|1 tbsp mustard oil|2 cups water','Warm the oil and briefly fry the dried chilli.|Add chopped tomatoes, turmeric and salt. Cook down to a pulp.|Stir in bottle gourd and water. Simmer until tender and serve with steamed rice.'],
['Jeera rice','Dinner',25,'seeds mix','1 cup basmati rice|1.75 cups water|1 tsp cumin seeds|1 tbsp ghee|0.5 tsp whole spice mix','Rinse rice well and drain.|Heat ghee and toast the cumin and whole spices until fragrant. Stir in rice.|Add water and salt. Cover and cook over low heat until tender, then rest for 5 minutes and fluff.'],
['Kala chana chaat','Snacks',10,'cumin chilli','2 cups cooked black chickpeas|1 tomato|0.5 onion|0.5 tsp cumin powder|0.25 tsp chilli powder|1 lemon','Chop the onion and tomato finely.|Toss with cooked chickpeas, spices and a pinch of salt.|Squeeze over the lemon and serve immediately.'],
['Paneer tikka','Snacks',40,'guntur cumin turmeric','250 g paneer|3 tbsp thick yoghurt|0.25 tsp Guntur chilli powder|0.5 tsp cumin powder|0.25 tsp turmeric|1 tbsp oil','Cube paneer. Whisk yoghurt with spices, salt and half the oil.|Coat the cubes in the marinade and chill for 20 minutes.|Heat remaining oil and sear the paneer on all sides until lightly charred.'],
['Aloo bhaji','Breakfast',20,'teja-yellow turmeric','3 potatoes|1 dried chilli|0.25 tsp turmeric|1 tbsp oil','Slice peeled potatoes into thin matchsticks and pat dry.|Heat oil and briefly toast a piece of dried chilli, adjusting to taste.|Add potatoes, turmeric and salt. Cook over medium heat, stirring until tender and crisp.'],
['Golden milk','Breakfast',10,'turmeric','2 cups milk|0.5 tsp turmeric|1 tsp grated ginger|1 tsp sugar','Combine milk, ginger and turmeric in a small saucepan.|Bring to a gentle simmer and stir for 5 minutes.|Strain into cups and sweeten to taste.']
]
const photoFor=i=>'<div class="dishImage" style="background-image:url(images/plate'+i+'.webp)"></div>'
const dishCards=ids=>'<div class="supper">'+ids.map(i=>{let [n,c,t]=book[i];return `<a href="#recipe-${i}">${photoFor(i)}<div><small>${c} · ${t} min</small><h3>${n} ↗</h3></div></a>`}).join('')+'</div>'
const band=(tag,title,body,cls='')=>`<section class="chapter ${cls}"><div class="wrap section">${heading(tag,title)}${body}</div></section>`
const jump=(id,title)=>`<button class="cta" data-jump="${id}">${title} ${icon('arrow')}</button>`
const cover=(pic,tag,t,p,action)=>`<section class="banner spread ${pic}"><div class="wrap"><small>${tag}</small><h1>${t}</h1><p>${p}</p>${action}</div></section>`
let meal='All',serves=2
const visibleRecipes=()=>dishCards(book.map((_,i)=>i).filter(i=>meal==='All'||book[i][1]===meal))
pages.recipes=()=>{meal='All';return cover('kitchen','Recipe of the week · 35 min','Golden <em>dal tadka.</em>','Cumin, dried chilli and hot ghee. Three ingredients that bring a pot of lentils to life.',cta('recipe-0','Cook this recipe'))+band('The Maharaja cookbook','What’s cooking?',`<div class="filters">${['All','Breakfast','Lunch','Dinner','Snacks'].map(t=>`<button data-meal="${t}" aria-pressed="${meal===t}">${t}</button>`).join('')}</div><div id="cooklist">${visibleRecipes()}</div>`,'center')+cover('valley','Flavours of Assam','A taste of <em>home.</em>','Mash warm potatoes with mustard oil and a crumbled chilli for a simple Assamese aloo pitika.',cta('recipe-3','Try aloo pitika'))}
function measured(i){return book[i][4].split('|').map((s,k)=>{let [q,...rest]=s.split(' ');return `<label class="check"><input type="checkbox" data-num="${k}"><b>${+(q*serves/2).toFixed(3)}</b> ${rest.join(' ')}</label>`}).join('')}
function cook(i){
 serves=2
 const [name,c,t,ids,_,method]=book[i]
 return `<section class="wrap section"><a class="back" href="#recipes">← All recipes</a><div class="split">${photoFor(i)}<div><small>${c} · ${t} min · ${t>=35?'Intermediate':'Easy'}</small><h2>${name}</h2><p>With ${ids.split(' ').map(id=>product(id).name.toLowerCase()).join(', ')}.</p><button class="cta" data-keep="${i}">${state.cookbook.includes(i)?'Saved ✓':'Save recipe'}</button></div></div></section>
 <section class="linen"><div class="wrap section split method"><div><div class="row"><h3>Ingredients</h3><div class="step"><button data-serv="-1" aria-label="One fewer serving">−</button><b id="serv">2 servings</b><button data-serv="1" aria-label="One more serving">+</button></div></div><div id="checklist">${measured(i)}</div><p>Adjust salt and chilli to taste.</p></div><div>${heading('Step by step','Method')}${(state.recipes[i]||method).split(/\||\n/).map((line,k)=>`<p><b>0${k+1}</b> &nbsp;${esc(line)}</p>`).join('')}</div></div></section>`+band('From the collection','Shop the ingredients',grid(ids.split(' ').map(product)))+band('More to try','Keep cooking',dishCards([1,3,5].map(n=>(i+n)%12)),'linen')
}
const notes={
 turmeric:['Golden & earthy',0,'Rice, lentils and milk','Stir into the base of a curry for even colour.',[0,4,11],2],
 seeds:['Nutty & warm',0,'Potatoes, rice and lentils','Toast in hot ghee until the seeds crackle.',[1,7,0],1],
 cumin:['Toasty & fragrant',0,'Yoghurt, chickpeas and paneer','Sprinkle over cool dishes just before serving.',[2,8,9],1],
 mix:['Layered & aromatic',1,'Pilaf and vegetable curries','Warm whole spices in oil before adding rice.',[7,6,1],1],
 chilli:['Bright & warming',3,'Gram flour, chickpeas and potatoes','Stir into moist ingredients to avoid scorching.',[5,8,10],0],
 guntur:['Bold & fiery',5,'Paneer and tomato gravies','Start with a pinch and adjust after tasting.',[9,5,8],0],
 'dry-chilli':['Smoky & warm',3,'Dal, potatoes and tomatoes','Toast whole, then crumble to taste.',[0,3,6],0],
 'teja-green':['Pungent & bright',4,'Dal and spice blends','Use a small piece in place of a regular dried chilli.',[0,6,3],0],
 'teja-yellow':['Fruity & hot',4,'Potatoes and lentils','Break into the hot oil for a sharper tempering.',[10,3,0],0]
}
const profile=p=>{const [title,heat,pair,tip]=notes[p.id];return `<div class="flavour"><small>Kitchen notes</small><h2>${title}</h2><div class="heat" aria-label="Estimated heat ${heat} of 5">${Array.from({length:5},(_,k)=>'<i class="'+(k<heat?'on':'')+'"></i>').join('')} Estimated heat · ${heat}/5</div><p>${tip}</p><b>Pairs well with</b><p>${pair}</p></div>`}
function fieldGuide(i){let p=products[i];return `<div class="split guidePane"><img src="images/detail${notes[p.id][5]}.webp" alt="Spice illustration"><div>${profile(p)}${cta('item-'+p.id,'View '+p.name)}</div></div>`}
pages.guide=()=>cover('story','Spice guide','Know your <em>spices.</em>','Explore the aromas, heat and cooking techniques behind nine Indian kitchen essentials.',jump('library','Open guide'))+band('The spice library','Find your flavour',`<div id="library" class="filters">${products.map((p,i)=>`<button data-profile="${i}" aria-pressed="${i===0}">${p.name}</button>`).join('')}</div><div id="field">${fieldGuide(0)}</div>`)+band('Spice origins','From plant to pantry',columns([['Turmeric','A rhizome that grows underground, dried and ground into golden powder.'],['Cumin','The small dried fruits of the cumin plant are known in the kitchen as jeera seeds.'],['Chillies','The fruits of capsicum plants can be dried whole, crushed or milled into powder.']]),'linen')+recipes()
function columns(data){return '<div class="columns">'+data.map(([t,p],i)=>`<div><small>0${i+1}</small><h3>${t}</h3><p>${p}</p></div>`).join('')+'</div>'}
function process(){return band('An illustrated guide','From spice to packet',`<div class="process">${[['Sourcing','Variety, growing conditions and harvest timing shape flavour.'],['Sorting & cleaning','Separating stems and debris prepares the harvest for use.'],['Grinding','Milling releases aromatic oils. Whole spices skip this step.'],['Packing','A good seal protects spices from humidity and light.']].map(([t,p],i)=>`<div><img loading="lazy" src="images/detail${i}.webp" alt=""><small>0${i+1}</small><h3>${t}</h3><p>${p}</p></div>`).join('')}</div><p class="caption">Illustrations of typical spice preparation. For batch-specific information, contact Star Food Udyog.</p>`,'linen')}
const valley=()=>cover('valley','Barak Valley · Assam','Our home in <em>Silchar.</em>','Between the river and the hills, rice, vegetables and a little mustard oil form the starting point for a favourite Assamese lunch.',cta('recipe-3','Make aloo pitika'))
const road=()=>band('Our journey','From Kathal Road to your kitchen',columns([['Silchar','Star Food Udyog packs Maharaja spices on Kathal Road, opposite Goshala.'],['The collection','Whole seeds for tempering, finely ground powders for colour and dried chillies for heat.'],['Your kitchen','The same spice can finish a family meal or season a restaurant pot. Choose packs to suit your kitchen.']]),'journey')
pages.about=()=>originPage().split('<section class="notes">')[0]+road()+process()+valley()+band('Our philosophy','Start with the spice.','<p>We like to let a familiar ingredient lead. Toast a whole seed, bloom a powder in oil or break a chilli into a pan. Each small choice changes the flavour of the dish.</p>'+cta('guide','Read the spice guide'),'center')+band('The collection','Meet the range',grid([product('turmeric'),product('seeds'),product('teja-green')])+cta('products','View all nine spices'),'linen center')
pages.quality=()=>cover('harvest','Quality & process','Inside the <em>packet.</em>','Learn how spices are prepared and what to check when choosing a pack.',jump('checks','Explore the guide'))+process()+band('At the shelf','Check your pack','<div id="checks">'+columns([['Seal','Look for a clean, intact seal and a dry packet.'],['Label','Confirm the ingredient list, pack weight, batch number and best-before date.'],['Storage','Reseal after use. Keep away from steam, heat and direct sunlight.']])+'</div>')+band('For trade buyers','Batch information',`<p>${state.info.license?'Registration · '+esc(state.info.license):'Ask for the current registration, label details or quality documents for your chosen batch.'}</p>${cta('contact','Make an enquiry')}`,'linen')
function detail(p){
 state.recent=[p.id,...state.recent.filter(id=>id!==p.id)].slice(0,6);persist()
 const n=notes[p.id],pics=[p.id+'1080','detail'+n[5],'plate'+n[4][0]]
 const related=products.filter(x=>x.id!==p.id).sort((a,b)=>Number(book[n[4][0]][3].split(' ').includes(b.id))-Number(book[n[4][0]][3].split(' ').includes(a.id))).slice(0,3)
 return `<div class="wrap section"><a class="back" href="#products">← All spices</a><div class="split"><div><button class="magnify" data-magnify aria-label="Enlarge selected photo">${img(p,true)}</button><div class="thumbs">${pics.map((v,i)=>`<button data-pic="${v}" aria-label="${['Packet','Spice illustration','Serving suggestion'][i]}" aria-pressed="${i===0}"><img src="images/${v}.webp" alt=""></button>`).join('')}</div></div>
 <div><small>${p.category}</small><div class="row"><h2>${p.name}</h2>${fav(p)}</div><p>${p.description}</p><label>Pack size<select aria-label="Pack size">${products.filter(x=>x.category===p.category&&(p.category==='Dry Chilli'||x.id===p.id||['chilli','guntur'].includes(p.id)&&['chilli','guntur'].includes(x.id))).map(x=>`<option value="${x.id}" ${x.id===p.id?'selected':''}>${esc(size(x))} · ${x.name}</option>`).join('')}</select></label>${buy(p)}<p>Price by quote · ${esc(available(p))}</p><details><summary>Ingredients & label</summary><p>${esc(state.stock[p.id]?.ingredients||'Confirm exact ingredients and allergens on the pack or request a label from the seller.')}</p></details><details><summary>Storage & shelf life</summary><p>Keep sealed in a cool, dry cupboard. Follow the best-before date printed on your batch.</p></details></div></div></div><div class="stickyBuy">${buy(p)}</div>
 <section class="linen"><div class="wrap section split">${profile(p)}${photoFor(n[4][0])}</div></section>`+band('Recommended dishes','In the kitchen',dishCards(n[4]))+band('Pairings','Complete your spice box',grid(related),'linen')+band('Customer reviews','From our customers',state.quotes.filter(q=>q.status==='Completed'&&q.review&&q.packs?.[p.id]).map(q=>'<p>Demo order · '+q.rating+'/5 · '+esc(q.review)+'</p>').join('')||'<p>No verified reviews yet for this spice.</p>','center')
}
function enquiry(kind){return `<section class="linen" id="enquiry"><div class="wrap section split"><div>${heading(kind==='Distribution'?'Partnerships':'Contact the team',kind==='Distribution'?'Introduce your business.':'How can we help?')}<p>Tell us what you need, your location and the quantities you have in mind.</p>${notice}</div><form id="ask"><label>Enquiry type<select name="type">${['Product information','Retail','Wholesale','Distribution','Delivery','Quality documents'].map(t=>'<option '+(t===kind?'selected':'')+'>'+t+'</option>').join('')}</select></label>${input('name','Name or business','','required maxlength="80"')}${input('city','City or service area','','required')}${input('mail','Email','','type="email" required')}<label>Message<textarea name="message" required maxlength="600"></textarea></label><button class="cta">Create demo enquiry →</button></form></div></section>`}
const delivery=()=>band('Shipping & logistics','Delivery to your area',columns([['Destination',state.info.area||'Include your city and PIN code so the seller can check delivery coverage.'],['Freight','The number and size of packs determine the shipment weight. Ask for freight with your quote.'],['Dispatch','Confirm availability and delivery dates with the seller before making a commitment.']]))
pages.distributor=()=>cover('valley','Trade partnerships','Grow with <em>Maharaja.</em>','Looking to supply Maharaja spices to stores in your area? Tell us about your network.',jump('enquiry','Apply as a distributor'))+band('Getting started','What to include',columns([['Your territory','List the towns, markets and routes you already serve.'],['Your customers','Tell us about your retail, catering or restaurant network.'],['Your requirements','Share the pack sizes and approximate monthly volumes you need.']]))+enquiry('Distribution')+delivery()+faq()
pages.contact=()=>cover('story','Contact Maharaja','Let’s <em>talk.</em>','Ask about a packet, plan a wholesale order or find us on Kathal Road in Silchar.',jump('enquiry','Make an enquiry'))+contactPage().split('<section class="wrap section faq"')[0]+enquiry('Product information')+delivery()+faq()
const table=()=>`<form id="catalogue">${products.map(p=>`<div class="packRow">${img(p)}<a href="#item-${p.id}">${p.name}</a><span>${esc(size(p))}</span><label>Packs<input type="number" min="0" max="999" value="0" aria-label="${p.name} packs" name="${p.id}" ${available(p)==='Unavailable'?'disabled':''}></label></div>`).join('')}<div class="row total"><b id="selectedPacks">0 packs</b><button class="cta">Add to quote →</button></div></form>`
pages.bulk=()=>cover('trade','Wholesale orders','Stock your <em>kitchen.</em>','Compare all nine spices and request a single quote for a mixed order.',jump('builder','Build a quote'))+band('For trade buyers','Who we supply',columns([['Retailers','Choose shelf packs across the range.'],['Restaurants & caterers','Plan quantities for daily menus and events.'],['Distributors','Discuss supply for your sales territory.']]))+band('Pack comparison','Build your order','<div id="builder">'+table()+'</div>','linen')+band('How it works','From selection to quote',columns([['Select','Choose the number of packs for each spice above.'],['Review','Check your selection and provide your delivery city.'],['Track','Follow your request from the account page.']]),'journey')+cover('valley','Distribution','Partner with <em>us.</em>','Introduce your business and the markets you serve.',cta('distributor','Explore partnerships'))+delivery()+enquiry('Wholesale')+faq()
const oldAccount=pages.account,oldAdmin=pages.admin,oldSaved=pages.saved
const recent=()=>band('Your history','Recently viewed',state.recent.length?grid(state.recent.map(product)):empty('Your most recent spices will appear here.'),'linen')
function empty(msg){return '<div class="empty"><span class="circle c0"></span><p>'+msg+'</p>'+cta('products','Discover spices')+'</div>'}
const inbox=()=>state.inbox.map(q=>'<p>'+q.id+' · '+esc(q.kind)+' · Received in demo</p>').join('')||'<p>No demo enquiries yet.</p>'
pages.saved=()=> (state.saved.length?oldSaved():page('Wishlist','Saved spices',empty('Use the heart on any packet to keep it here.')))+band('Suggestions','Try these next',grid(products.filter(p=>!state.saved.includes(p.id)).slice(0,3)))+recent()
pages.account=()=>oldAccount().replace('Welcome, demo buyer','Welcome, '+esc(state.nickname||'demo buyer')).replace('No quote requests yet.','Your next request will appear here.')+band('Your details','Buyer profile',`<form id="profile">${notice}${input('nickname','Display name',state.nickname,'maxlength="40"')}${input('address','Saved delivery address',state.address,'maxlength="170"')}${input('town','City',state.town)}${input('postcode','PIN code',state.postcode,'pattern="[1-9][0-9]{5}"')}<button class="cta">Save locally</button></form><h3>Enquiries</h3>${inbox()}`,'linen')+band('Your cookbook','Saved recipes',state.cookbook.length?dishCards(state.cookbook):cta('recipes','Find recipes'))+recent()
pages.admin=()=>oldAdmin()+band('Seller inbox','Demo enquiries',inbox(),'linen')
const groups={Shop:[['products','All spices'],['category-0','Ground spices'],['category-1','Whole spices'],['category-2','Dry chillies'],['guide','Spice guide']],Wholesale:[['bulk','Wholesale catalogue'],['distributor','Become a distributor'],['account','Track quotes']],Story:[['about','Our story'],['quality','Quality & process']]}
const links=arr=>arr.map(([id,t])=>'<a href="#'+id+'">'+t+'</a>').join('')
const toggle=key=>`<button data-do="menu" data-group="${key}" aria-expanded="false" aria-controls="menu">${key==='Story'?'Our story':key} <svg viewBox="0 0 24 24"><path d="m5 9 7 7 7-7"/></svg></button>`
$('nav').innerHTML='<a href="#home">Home</a>'+toggle('Shop')+'<a href="#recipes">Recipes</a>'+toggle('Wholesale')+toggle('Story')+'<a href="#contact">Contact</a>'
$('.foot div:nth-child(2)').insertAdjacentHTML('beforeend',links([['guide','Spice guide'],['quality','Quality & process']]))
$('.foot div:nth-child(3)').insertAdjacentHTML('beforeend',links([['distributor','Become a distributor']]))
function expand(b){
 let k=b.dataset.group||'All',m=$('#menu')
 if(!m.hidden&&m.dataset.key===k)return menu(false)
 m.dataset.key=k
 let values=groups[k]||[...groups.Shop,...groups.Wholesale,...groups.Story.slice(0,2),['recipes','Recipes'],['saved','Wishlist'],['contact','Contact']]
 let pic={Shop:'spices',Wholesale:'hero',Story:'harvest',All:'story'}[k]
 m.innerHTML='<div class="wrap mega"><div class="links">'+links(values)+'</div><img alt="" src="images/'+pic+'.webp"></div>'
 menu(true);all('[data-do=menu]').forEach(el=>el.setAttribute('aria-expanded',el===b))
}
function ready(){
 all('nav button').forEach(el=>el.classList.toggle('active',groups[el.dataset.group].some(([id])=>id===route)||el.dataset.group==='Shop'&&route.startsWith('item-')))
 if(route==='cart'&&$('#quote')){
 for(const [n,key] of [['customer','nickname'],['city','town'],['pin','postcode']])$('#quote').elements[n].value=state[key]||''
 if(state.address)$('#quote button').insertAdjacentHTML('beforebegin',input('street','Address',state.address))
 }
 if(route==='account')all('.record').forEach((el,i)=>{let q=state.quotes[i];el.insertAdjacentHTML('beforeend','<progress max="4" value="'+Math.min(4,statusList.indexOf(q.status)+1)+'" aria-label="Quote progress"></progress><button class="line" data-repeat="'+i+'">Reorder selection</button>')})
 all('#catalogue input').forEach(el=>el.oninput=()=>$('#selectedPacks').textContent=all('#catalogue input').reduce((s,n)=>s+Number(n.value),0)+' packs')
 let variant=$('[aria-label="Pack size"]');if(variant&&variant.options.length===1){variant.disabled=true;variant.style.opacity=1}if(variant)variant.onchange=()=>location.hash='item-'+variant.value
 if(!calm.matches)all('.process>div,.columns>div,.supper a,.origins,.guidePane,.packRow').forEach(el=>reveal.observe(el))
}
document.addEventListener('click',e=>{
 let b=e.target.closest('button');if(!b)return
 const d=b.dataset
 if(d.jump)document.getElementById(d.jump)?.scrollIntoView({behavior:calm.matches?'instant':'smooth'})
 if(d.meal){meal=d.meal;all('[data-meal]').forEach(el=>el.setAttribute('aria-pressed',el===b));$('#cooklist').innerHTML=visibleRecipes()}
 if(d.serv){let i=Number(route.slice(7)),checked=all('#checklist :checked').map(el=>el.dataset.num);serves=Math.max(1,Math.min(12,serves+Number(d.serv)));$('#serv').textContent=serves+(serves===1?' serving':' servings');$('#checklist').innerHTML=measured(i);checked.forEach(n=>all('#checklist input')[n].checked=true)}
 if(d.keep){let i=+d.keep;state.cookbook=state.cookbook.includes(i)?state.cookbook.filter(k=>k!==i):[...state.cookbook,i];persist();b.textContent=state.cookbook.includes(i)?'Saved ✓':'Save recipe'}
 if(d.profile){all('[data-profile]').forEach(el=>el.setAttribute('aria-pressed',b===el));$('#field').innerHTML=fieldGuide(+d.profile)}
 if(d.pic){all('[data-pic]').forEach(el=>el.setAttribute('aria-pressed',el===b));$('.magnify img').src='images/'+d.pic+'.webp';$('.magnify img').alt=b.getAttribute('aria-label')}
 if('magnify' in d)show(product(route.slice(5)).name,$('.magnify').innerHTML)
 if(d.repeat){let q=state.quotes[+d.repeat];for(let [k,v] of Object.entries(q.packs))state.cart[k]=Math.min(999,(state.cart[k]||0)+v);persist();bag()}
})
document.addEventListener('submit',e=>{
 let f=e.target;if(!['catalogue','ask','profile'].includes(f.id))return
 e.preventDefault();e.stopImmediatePropagation();const d=Object.fromEntries(new FormData(f))
 if(f.id==='catalogue'){
 if(!Object.values(d).some(Number))return toast('Choose at least one pack')
 for(const [id,n] of Object.entries(d))if(+n)state.cart[id]=Math.min(999,(state.cart[id]||0)+Number(n))
 persist();f.reset();$('#selectedPacks').textContent='0 packs';bag()
 }else if(f.id==='ask'){
 const id='EN-'+(1001+state.inbox.length);state.inbox.unshift({id,kind:d.type});persist();f.reset();show('Demo enquiry saved','<p>'+id+' · Only the reference and enquiry type are kept locally. No message was sent.</p>'+cta('account','View enquiries'))
 }else{Object.assign(state,d);persist();render();toast('Saved in this browser')}
},true)


fetch('/products.json').then(r=>r.json()).then(data=>{products=data;render()})
