import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fullBackup } from "../scripts/publish-book-package.mjs";

test("uses the existing full-backup command with the exact source and records the fresh artifact", (t) => {
  const directory=mkdtempSync(join(tmpdir(),"ys93-backup-"));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const source="postgresql://audit:unused@source.invalid/test";
  let called=false;
  const result=fullBackup(source,{directory,run:(command,args,options)=>{
    called=true;
    assert.equal(command,"42go");
    assert.deepEqual(args,["backup","--full"]);
    assert.equal(options.env.BACKUP_DATABASE_URL,source);
    writeFileSync(join(directory,"20261027T190000Z.dump.full.sql"),"BEGIN;\nINSERT INTO example VALUES (1);\nCOMMIT;\n");
  }});
  assert.equal(called,true);
  assert.match(result.sha256,/^[a-f0-9]{64}$/);
  assert.ok(result.bytes>0);
});
test("backup command failure, missing artifact and incomplete SQL block publication", (t) => {
  for(const mode of ["failure","missing","incomplete"]){
    const directory=mkdtempSync(join(tmpdir(),"ys93-backup-"));
    t.after(()=>rmSync(directory,{recursive:true,force:true}));
    assert.throws(()=>fullBackup("postgresql://audit:unused@source.invalid/test",{directory,run:()=>{
      if(mode==="failure")throw Error("private failure text");
      if(mode==="incomplete")writeFileSync(join(directory,"20261027T190001Z.dump.full.sql"),"BEGIN;\n");
    }}),/backup|42Go/i);
  }
});
