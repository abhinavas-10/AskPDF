const $=id=>document.getElementById(id)
let rows=[],busy=false,gemini=false,previous=''
$('mode').textContent='Public demo · Extracts'
$('privacy').textContent='PDF text is processed on the server for extraction. Questions are matched in your browser. Limit 2 MB.'
$('drop').querySelector('p').textContent='or drop it here · up to 2 MB'
fetch('/api/mode').then(r=>r.json()).then(mode=>{
 gemini=mode.gemini===true
 if(gemini){
 $('mode').textContent='Gemini · AI answers'
 $('privacy').textContent='PDF passages and questions are sent to Gemini for answers. Limit 2 MB and 80,000 characters.'
 }
}).catch(()=>{}).finally(()=>{$('pick').disabled=$('sample').disabled=false})
function add(tag,text,cls=''){
 const el=document.createElement(tag)
 el.className=cls
 el.textContent=text
 $('thread').append(el)
 return el
}
async function start(file){
 if(!file||busy)return
 if(file.size>2200000){$('status').textContent='Choose a PDF under 2 MB.';return}
 busy=true
 $('status').textContent='Extracting pages…'
 try{
 const data=await new Promise((resolve,reject)=>{
 const reader=new FileReader()
 reader.onload=()=>resolve(reader.result.split(',')[1])
 reader.onerror=reject
 reader.readAsDataURL(file)
 })
 const r=await fetch('/api/parse',{method:'POST',headers:{'Content-Type':'application/json','X-AskPDF':'1'},body:JSON.stringify({pdf:data})})
 const result=await r.json()
 if(!r.ok)throw Error(result.error||'Extraction failed.')
 rows=result.rows
 $('home').hidden=true
 $('chat').hidden=false
 $('name').textContent=file.name
 $('status').textContent=''
 add('article','Ready. Ask what this document is about, or ask about a specific detail.')
 if(file.name==='Field guide.pdf')$('question').value='When is the planting workshop?'
 $('question').focus()
 }catch(e){$('status').textContent=e.message}
 finally{busy=false}
}
$('pick').onclick=()=>$('file').click()
$('file').onchange=e=>{start(e.target.files[0]);e.target.value=''}
$('sample').onclick=async()=>{
 try{await start(new File([await(await fetch('/sample.pdf')).blob()],'Field guide.pdf'))}
 catch(e){$('status').textContent=e.message}
}
$('drop').ondragover=e=>{e.preventDefault();$('drop').className='active'}
$('drop').ondragleave=()=>$('drop').className=''
$('drop').ondrop=e=>{e.preventDefault();$('drop').className='';start(e.dataTransfer.files[0])}
$('reset').onclick=()=>location.reload()
function terms(s){
 return new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>! /^(?:[a-z]|the|of|this|pdf|document|can|you|from|to|and|in|is|are|do|does|what|where|when|why|how|for|on|it|was|who|which|about|tell|me|an)$/.test(t)))
}
document.querySelector('form').onsubmit=async e=>{
 e.preventDefault()
 const q=$('question').value.trim()
 if(!q)return
 $('question').value=''
 add('article',q,'user')
 if(gemini){
 const out=add('article','Generating answer…')
 $('question').disabled=true
 try{
 const r=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json','X-AskPDF':'1'},body:JSON.stringify({question:q,rows,previous})})
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'Gemini request failed.')
 out.textContent=data.answer
 previous=q
 for(const page of data.pages||[]){
 const box=add('details','')
 const title=document.createElement('summary')
 title.textContent='Page '+page+' · View passage'
 const quote=document.createElement('blockquote')
 quote.textContent=rows.filter(r=>r.page===page).map(r=>r.text).join('\\n\\n')
 box.append(title,quote)
 }
 }catch(err){out.textContent=err.message}
 finally{$('question').disabled=false;$('question').focus()}
 return
 }
 const normalized=q.toLowerCase().replace(/\bwhta\b/g,'what').replace(/[?!.]+$/,'').trim()
 const overview=/^(what is this( (pdf|document|file))?|what is (this|the) (pdf|document|file) about|summari[sz]e( this( (pdf|document|file))?)?|summary|give me a (summary|overview)( of this (pdf|document|file))?|tell me about this( (pdf|document|file))?)$/.test(normalized)
 if(overview){
 const passages=rows.slice(0,3)
 const excerpt=passages.map(r=>r.text.slice(0,450)+(r.text.length>450?'…':'')+' [p. '+r.page+']').join('\n\n')
 add('article','Document overview from the opening passages\n\n'+excerpt)
 for(const m of passages){
 const box=add('details','')
 const title=document.createElement('summary')
 title.textContent='Page '+m.page+' · View passage'
 const quote=document.createElement('blockquote')
 quote.textContent=m.text
 box.append(title,quote)
 }
 $('question').focus()
 return
 }
 const words=terms(normalized)
 const groups=[
  ['skills','skill','technologies','technology','tools','languages','python','javascript','sql','react','django'],
  ['education','degree','college','university','studied','academic','bachelor','school','cgpa'],
  ['projects','project','built','developed','application','system','implemented'],
  ['experience','internship','intern','work','company','employment','role'],
  ['contact','email','phone','linkedin','github','reach'],
  ['certifications','certification','certificates','certificate','courses']
 ]
 const intent=groups.find(g=>g.slice(0,4).some(t=>words.has(t)))
 const windows=[]
 for(const row of rows){
 const parts=row.text.split(/\s+/)
 for(let i=0;i<parts.length;i+=25){
 const text=parts.slice(i,i+55).join(' ')
 if(!text)continue
 const tokens=terms(text)
 const direct=[...words].filter(w=>tokens.has(w)).length
 const related=intent?intent.filter(w=>tokens.has(w)).length:0
 const score=direct*3+Math.min(related,5)+(intent&&tokens.has(intent[0])?4:0)
 if(score>0)windows.push({text,page:row.page,score})
 if(i+55>=parts.length)break
 }
 }
 const matches=windows.sort((a,b)=>b.score-a.score).filter((m,i,a)=>!a.slice(0,i).some(n=>n.page===m.page && n.text.includes(m.text.slice(0,80)))).slice(0,2)
 add('article',matches.length?matches[0].text+' [p. '+matches[0].page+']':'I could not find a matching passage. Try a specific name, skill, project or topic from the PDF.')
 for(const m of matches){
 const box=add('details','')
 const title=document.createElement('summary')
 title.textContent='Page '+m.page+' · View passage'
 const quote=document.createElement('blockquote')
 quote.textContent=m.text
 box.append(title,quote)
 }
 $('question').focus()
}
