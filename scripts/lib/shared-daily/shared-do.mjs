import {DurableObject} from 'cloudflare:workers';
import {client} from './client.mjs';
import {Pool} from './shared-core.mjs';
export class SharedDaily extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  const db=ctx.storage.sql;
  db.exec('CREATE TABLE IF NOT EXISTS daily (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
  this.pool=new Pool({
   get:key=>JSON.parse(db.exec('SELECT body FROM daily WHERE id=?',key).toArray()[0]?.body??'null'),
   put:(key,rows)=>db.exec('INSERT OR REPLACE INTO daily VALUES(?,?)',key,JSON.stringify(rows))
  },client(env));
 }
 async evidence(records){return this.pool.evidence(records)}
 async read(board,name,args){return this.pool.read(board,name,args)}
}
