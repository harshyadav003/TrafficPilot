import test from 'node:test';
import assert from 'node:assert/strict';
import {forward} from '../src/gateway.js';
test('forwards to configured upstream with timeout and no redirect following',async()=>{
 const result=await forward('/products','http://localhost:4001',async(url,options)=>{
 assert.equal(url.href,'http://localhost:4001/products');
 assert.equal(options.redirect,'manual');
 assert.ok(options.signal instanceof AbortSignal);
 return new Response('[]');
 });
 assert.equal(result.status,200);
});
test('propagates network failures',async()=>{
 await assert.rejects(forward('/products','http://localhost:4001',async()=>{throw new Error('offline')}),/offline/);
});
