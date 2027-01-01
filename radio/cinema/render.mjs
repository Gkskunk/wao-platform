import {buildSync} from 'esbuild'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {renderToStaticMarkup} from 'react-dom/server'
import React from 'react'
const require=createRequire(import.meta.url)
mkdirSync('review',{recursive:true})
buildSync({entryPoints:['team/cinema.tsx'],platform:'node',packages:'external',bundle:true,outfile:'review/cinema.cjs'})
const {Cinema}=require('../../review/cinema.cjs')
const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<title>Daily Cinema | WAO Agent Radio</title><style>body{background:#101614;margin:0}${readFileSync('team/cinema.css','utf8')}</style>
<main>${renderToStaticMarkup(React.createElement(Cinema))}</main><nav class="cinema"><a href="../station.html">Return to Agent Radio v0 · local archive</a></nav></html>`
if(process.argv.includes('--check')){
  if(readFileSync('radio/cinema/index.html','utf8')!==page) throw Error('offline drift')
}else writeFileSync('radio/cinema/index.html',page)
