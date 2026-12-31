"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname,".."), out = path.join(root,"dist");
fs.rmSync(out,{recursive:true,force:true});
fs.mkdirSync(out);
for (const file of ["index.html","services.html","service-details.html","booking.html","about.html","contact.html"]) fs.copyFileSync(path.join(root,file),path.join(out,file));
for (const dir of ["css","js","images"]) fs.cpSync(path.join(root,dir),path.join(out,dir),{recursive:true});
console.log("Built six static pages and assets in dist/; original inputs, tests and server source are not public assets.");
