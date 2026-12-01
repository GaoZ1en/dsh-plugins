import test from 'node:test'
import assert from 'node:assert/strict'
import { pdfInternalDiagnostic, nativeLoadFailureName } from '../src/carrier.mjs'
test('load promises expose only known native error names, never full error messages or URLs',()=>{
  assert.equal(nativeLoadFailureName({message:'ERR_FAILED (-2) loading https://private.example/?secret=1'}),'ERR_FAILED')
  assert.equal(nativeLoadFailureName({code:'ERR_ABORTED',message:'private'}),'ERR_ABORTED')
  assert.equal(nativeLoadFailureName({message:'private body https://example/ERR_FAILED'}),null)
})
const PDF='chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'
test('PDF diagnostic reports only static internal resource names and bounded error categories',()=>{
  assert.equal(pdfInternalDiagnostic({sourceId:'chrome://resources/js/assert.js?secret=not-recorded',level:3,message:'net::ERR_BLOCKED_BY_CLIENT private content',line:9}),
    'PDF: ERR_BLOCKED_BY_CLIENT chrome://resources/js/assert.js:9')
  assert.equal(pdfInternalDiagnostic({details:{sourceId:PDF+'pdf_viewer.js#private',level:'error',message:'Uncaught TypeError: private content',lineNumber:42}}),
    'PDF: TypeError '+PDF+'pdf_viewer.js:42')
})
test('unrelated website console, known internal informational logs, and nonstatic paths are ignored',()=>{
  for(const event of [
    {sourceId:'https://private.example/secret',level:3,message:'private'},
    {sourceId:'chrome-extension://other/view.js',level:3,message:'private'},
    {sourceId:PDF+'foo.js',level:0,message:'private'},
    {sourceId:PDF+'%E7%A7%81%E5%AF%86.js',level:3,message:'private'},
    {sourceId:'file:///private/data',level:3,message:'private'},
  ]) assert.equal(pdfInternalDiagnostic(event),null)
})
test('native failed-load errors may identify an internal subframe without exposing document URL or contents',()=>{
  assert.equal(pdfInternalDiagnostic({validatedURL:PDF+'index.html?src=https://private.example',errorCode:-20,isMainFrame:false},true),
    'PDF: ERR_BLOCKED_BY_CLIENT '+PDF+'index.html')
  assert.equal(pdfInternalDiagnostic({validatedURL:'https://private.example/a',errorCode:-20},true),null)
})
