const visitorAddress="Star Food Udyog, Opposite Goshala, Kathal Road, Silchar, Cachar, Assam 788005"
const mapsURL='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent('Silchar Gaushala, Kathal Road, Silchar, Assam, India')
function originPage(){
 return `<section class="origin"><div class="wrap">
 <small>Our story</small><h1>From Silchar,<br><em>with spice.</em></h1>
 <p>In our corner of Assam, the first sound of a meal is often the crackle of cumin in hot oil.</p>
 <button class="readOn" data-scroll="origins"><span>↓</span> Meet Maharaja</button></div></section>
 <section id="origins" class="wrap origins section"><div class="portrait"><img src="images/spices.webp" alt="Cumin seeds, turmeric and dried red chillies"></div>
 <div>${heading("Star Food Udyog","Every kitchen has<br>its own <em>measure.</em>")}
 <p>A pinch of turmeric in the dal. A whole chilli in the tadka. A little roasted jeera stirred into cool yoghurt. The measures change from family to family.</p>
 <p>On Kathal Road in Silchar, Star Food Udyog packs the Maharaja spices that go into those everyday dishes. Our range brings together whole seeds, ground spices and dried chillies, from 100 g packets for the kitchen shelf to 10 kg bags for busy restaurants.</p>
 <a class="line" href="#contact">Find us in Silchar ↗</a></div></section>
 <section class="notes"><div class="wrap section center">${heading('The collection','Three ways to season')}
 <div class="grid">${[['Ground spices','A spoonful of colour for dals and curries.'],['Whole spices','Toast in ghee to release their aroma.'],['Dry chillies','Temper whole or crush for a little heat.']].map(([t,p],i)=>`<a href="#category-${i}"><span class="circle c${i}"></span><h3>${t} →</h3><p>${p}</p></a>`).join('')}</div></div></section>
 ${banner('kitchen','In the kitchen','The finishing <em>touch.</em>','See how cumin and a whole dried chilli transform a simple bowl of dal.','recipe-0','Cook dal tadka')}`
}
function contactPage(){
 const phone=state.info.phone
 return `<section class="wrap location">
 <div class="visit"><small>Contact Maharaja</small><h1>Find us in<br><em>Silchar.</em></h1>
 <div class="address">${icon('pin')}<div><h3>Star Food Udyog</h3><address>Opposite Goshala, Kathal Road<br>Silchar, Cachar, Assam 788005</address></div></div>
 <div class="pair"><a class="cta" href="${mapsURL}" target="_blank" rel="noopener">Google Maps ↗</a><button class="line" id="copyAddress">Copy address</button></div>
 ${state.info.license?'<p>FSSAI · '+esc(state.info.license)+'</p>':''}</div>
 <div class="mapFrame">
 <a class="illustration" href="${mapsURL}" aria-label="Search for the Goshala landmark on Google Maps" target="_blank" rel="noopener">
 <svg class="landscape" aria-hidden="true" viewBox="0 0 640 410" preserveAspectRatio="xMidYMid slice">
 <defs><pattern id="groves" width="34" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(24)"><circle cx="14" cy="14" r="9" fill="#d6d5b8"/><circle cx="12" cy="12" r="8" fill="#e3e4c9"/></pattern>
 <pattern id="lines" width="12" height="12" patternTransform="rotate(35)" patternUnits="userSpaceOnUse"><path d="M0 0V12" stroke="#e6d7bc" stroke-width="3"/></pattern>
 <g id="grove"><circle r="22" fill="#d2d3ab"/><circle cx="-4" cy="-4" r="20" fill="#dfe2be" stroke="#bfc393"/><path d="M-8 -17Q-22 -10 -16 3" fill="none" stroke="#f8f7df" stroke-width="2"/></g>
 <g id="pairTree"><use href="#grove"/><use href="#grove" x="35" y="14"/></g></defs>
 <rect width="640" height="410" fill="#f1e8d4"/>
 <path d="M-20 0H200L130 132L0 145ZM480 420L550 296H660V430Z" fill="url(#groves)"/>
 <path d="M0 294L126 281L174 435H0ZM461 0H650V114L505 136Z" fill="url(#lines)"/>
 <g fill="none" stroke="#fffaf0" stroke-width="10"><path d="M204 -6L114 168M449 -20L524 169M123 241L182 427M554 239L458 430"/></g>
 <g fill="#ddcbb0" stroke="#ccba9a" stroke-width="1.4"><path d="M81 296h32v37H81zM34 325h37v53H34zM84 344h42v30H84zM529 46h39v43h-39zM578 51h30v71h-30zM530 103h30v26h-30z"/></g>
 <use href="#pairTree" x="154" y="130"/><use href="#pairTree" x="475" y="123"/><use href="#pairTree" x="161" y="277"/><use href="#pairTree" x="475" y="290"/><use href="#grove" x="431" y="352"/><use href="#grove" x="204" y="355"/>
 <path d="M0 205H640" stroke="#d8bd8a" stroke-width="62"/><path d="M0 205H640" stroke="#fffaf0" stroke-width="57"/><path d="M0 205H640" stroke="#e4c48f" stroke-width="39"/><path d="M0 205H640" stroke="#fff7da" stroke-dasharray="14 10" stroke-width="2.5"/>
 </svg>
 <span class="plantName">Star Food Udyog</span><span class="locPin">${icon('pin')}</span>
 <span class="roadName">Kathal Road</span>
 <span class="landmark"><svg viewBox="0 0 44 36"><path d="M3 16 22 3l19 13H3Zm4 1v15h30V17M16 32V21h12v11M2 33h40M22 3V0"/></svg>Goshala</span></a>
 <div class="mapNote">Landmark sketch · Not to scale <span>Silchar, Assam</span></div></div></section>
 <section class="helpBand"><div class="wrap">${[
 ['box','Wholesale pricing','Choose your spices and pack quantities for a mixed quote.','bulk','Start a quote'],
 ['doc','Existing enquiries','Check the status of a request or review a price estimate.','account','Track a quote'],
 phone?['user','Talk to our team','Ask about pack sizes, availability or delivery.','https://wa.me/'+phone,'Open WhatsApp']:['pin','Delivery & coverage',state.info.area||'Share your city and PIN code with your quote to confirm delivery.','faq','Delivery FAQs']
 ].map(([k,t,p,url,label])=>`<div>${icon(k)}<h3>${t}</h3><p>${esc(p)}</p><a href="${url.startsWith('https:')?url:'#'+url}">${label} →</a></div>`).join('')}</div></section>${faq()}`
}
document.addEventListener('click',async e=>{
 if(e.target.closest('[data-scroll]'))document.getElementById('origins').scrollIntoView({behavior:calm.matches?'instant':'smooth'})
 if(e.target.closest('#copyAddress')){
 try{await navigator.clipboard.writeText(visitorAddress);toast('Address copied')}
 catch{show('Our address','<p>'+visitorAddress+'</p>')}
 }
})
