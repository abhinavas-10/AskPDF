import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {split} from '../rag.js'

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } }
export default async function handler(req, res) {
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='POST') return res.status(405).end()
  if(req.headers['x-askpdf']!=='1') return res.status(403).end()
  const encoded=req.body?.pdf
  if(typeof encoded!=='string'||encoded.length>3_000_000) return res.status(400).json({error:'Choose a PDF under 2 MB.'})
  let task
  try {
    const bytes=Buffer.from(encoded,'base64')
    if(bytes.subarray(0,5).toString()!=='%PDF-') throw Error()
    task=getDocument({data:new Uint8Array(bytes),useSystemFonts:true,isEvalSupported:false,disableFontFace:true})
    const doc=await task.promise
    if(doc.numPages>150) throw Error()
    const pages=[]
    let length=0
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i)
      const content=await page.getTextContent()
      const text=content.items.map(item=>item.str||'').join(' ')
      length+=text.length
      if(length>500000) throw Error()
      pages.push(text)
    }
    return res.status(200).json({rows:split(pages)})
  } catch {
    return res.status(400).json({error:'Unable to read this PDF. Use a smaller file with selectable text.'})
  } finally {
    if(task) await task.destroy().catch(()=>{})
  }
}
