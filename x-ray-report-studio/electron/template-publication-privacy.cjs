'use strict';
const p=require('./template-protocol.cjs');
// A proposal's base SHA-256 is protocol metadata, not authored text. The
// unchanged publisher independently binds it to the exact source bytes before
// preparing a release. Keep all authored content under the existing scanner.
function publicationPrivacy(value,strict){
 if(value?.template&&Object.hasOwn(value,'baseSha256')){
  p.check(typeof value.baseSha256==='string'&&/^[a-f0-9]{64}$/.test(value.baseSha256),'HASH');
  const {baseSha256,...authored}=value;return strict(authored);
 }
 return strict(value);
}
module.exports={publicationPrivacy};
