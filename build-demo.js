import {cp,mkdir,readFile,writeFile} from 'node:fs/promises'
await mkdir('dist',{recursive:true})
await cp('public','dist',{recursive:true})
const html=await readFile('public/index.html','utf8')
await writeFile('dist/index.html',html.replace('/app.js','/demo.js'))
