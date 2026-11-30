'use strict';
function safeError(e){
 const continuity={};
 for(const key of ['templateId','fieldId'])if(typeof e?.[key]==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(e[key]))continuity[key]=e[key];
 for(const key of ['sourceCatalogVersion','targetCatalogVersion','sourceTemplateVersion','targetTemplateVersion'])if(typeof e?.[key]==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(e[key]))continuity[key]=e[key];
 if(['REQUIRED_FIELD_MISSING','REQUIRED_FIELD_CHANGED','UNSUPPORTED_FIELD_TRANSFORMATION','INVALID_FIELD_STRUCTURE'].includes(e?.reason))continuity.reason=e.reason;
 return {...continuity,errorType:/^[A-Za-z]{1,40}$/.test(e?.errorType??e?.name??'')?(e.errorType??e.name):'Error',code:/^[A-Z][A-Z0-9_]{0,99}$/.test(e?.code??'')?e.code:'ADMIN_OPERATION_FAILED',phase:/^[a-z-]{1,40}$/.test(e?.phase??'')?e.phase:'admin',httpStatus:Number.isInteger(e?.httpStatus)&&e.httpStatus>=100&&e.httpStatus<=599?e.httpStatus:null,requestId:typeof e?.requestId==='string'&&/^[A-Za-z0-9:-]{1,100}$/.test(e.requestId)?e.requestId:null,operationId:typeof e?.operationId==='string'&&/^[a-f0-9-]{36}$/.test(e.operationId)?e.operationId:null};}
module.exports={safeError};
