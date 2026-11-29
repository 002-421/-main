import {compactWordSpaces} from './word-spacing.ts';
import { previewPageLayout } from './page-geometry.ts';
import type { RichNode } from './model';
const text = (n: RichNode): string => n.text ?? (n.content ?? []).map(text).join('');
function compactManualRuleNeighbors(nodes: RichNode[]) {
 for (let i = 0; i < nodes.length; i++) {
  const node = nodes[i];
  if (node.type === 'paragraph' || node.type === 'heading') {
   if (nodes[i - 1]?.type === 'horizontalRule' && nodes[i - 1]?.attrs?.manual) node.attrs = {...node.attrs, spaceBeforePt: 0};
   if (nodes[i + 1]?.type === 'horizontalRule' && nodes[i + 1]?.attrs?.manual) node.attrs = {...node.attrs, spaceAfterPt: 0};
  }
 }
}
const conclusionLabel = /^\s*заключение\s*(?:[:.]|$)/iu;
const trailingReportBlock = /^\s*(?:рекомендац|рекомендован|врач(?:-рентгенолог)?\s*:|дата\s*:)/iu;
const hasBody = (node: RichNode) => node.type !== 'horizontalRule' && Boolean(text(node).trim());

function compactPrintRules(flat:RichNode[]){const nodes:RichNode[]=[];
 for(let i=0;i<flat.length;){if(flat[i].type!=='horizontalRule'){nodes.push(flat[i++]);continue;}let end=i+1;while(end<flat.length&&(flat[end].type==='horizontalRule'||flat[end].type==='paragraph'&&!flat[end].attrs?.pageBreakBefore&&!text(flat[end]).trim()&&!(flat[end].content??[]).some(n=>n.type!=='text'&&n.type!=='hardBreak')))end++;const group=flat.slice(i,end),rules=group.filter(n=>n.type==='horizontalRule');if(rules.length>1){const manual=rules.filter(n=>n.attrs?.manual);nodes.push(...(manual.length?manual:[rules[0]]));}else nodes.push(...group);i=end;}
 return nodes;
}
/** Indices in the flattened print copy. A label with text on the same line is already its own body. */
export function printConclusion(nodes: RichNode[], firstConclusionBlock = 0) {
 const heading = nodes.findIndex((node, index) => index >= firstConclusionBlock &&
  ['paragraph','heading'].includes(node.type) && conclusionLabel.test(text(node)));
 if (heading < 0) return null;
 const standalone = !text(nodes[heading]).replace(conclusionLabel, '').trim();
 let body = heading;
 if (standalone) {
  body = heading + 1;
  while (body < nodes.length && !hasBody(nodes[body])) body++;
  if (body === nodes.length || trailingReportBlock.test(text(nodes[body]))) body = heading;
 }
 let description = heading - 1;
 while (description >= 0 && !hasBody(nodes[description])) description--;
  let end=body+1;
 while(end<nodes.length&&!trailingReportBlock.test(text(nodes[end]))&&nodes[end].type!=='horizontalRule')end++;
 return {description, heading, body, end};
}
const flatten=(nodes: RichNode[]):RichNode[]=>nodes.flatMap(node=>node.type==='reportSection'?flatten(node.content??[]):[node]);
export function firstPrintedConclusionBlock(doc:RichNode) {
 const sections=doc.content??[];
 const index=sections.findIndex(node=>node.type==='reportSection'&&node.attrs?.id==='conclusion');
 return index>=0?compactPrintRules(flatten(sections.slice(0,index))).length:0;
}
/** Print-only copy. Preserve text, explicit fonts and the editor's saved document. */
export type PrintBox = {width:number;height:number;imageHeight?:number;conclusionFits?:boolean;splitConclusionParagraphs?:number[]};
export function preparePrintDocument(input: RichNode, box?: PrintBox, releaseDescriptionKeep = false): RichNode {
 const doc=structuredClone(input);
 const geometry=previewPageLayout(doc),maxWidth=box?.width??(geometry.widthMm-geometry.leftMm-geometry.rightMm)*96/25.4,maxHeight=box?.imageHeight??box?.height??(geometry.heightMm-geometry.topMm-geometry.bottomMm)*96/25.4;
 if(maxWidth<=0||maxHeight<=0)throw new Error('Поля не оставляют безопасной области печати.');
 const images=(n:RichNode)=>{if(n.type==='image'&&typeof n.attrs?.width==='number'&&typeof n.attrs?.height==='number'){const ratio=Math.min(1,maxWidth/n.attrs.width,maxHeight/n.attrs.height);if(ratio<1)n.attrs={...n.attrs,width:n.attrs.width*ratio,height:n.attrs.height*ratio};}n.content?.forEach(images);};images(doc);
 const flatten=(nodes:RichNode[]):RichNode[]=>nodes.flatMap(n=>n.type==='reportSection'?flatten(n.content??[]):[n]);
 const nodes=compactPrintRules(flatten(doc.content??[]));
 const trimEmpty=(nodes:RichNode[]):RichNode[]=>nodes.filter(n=>n.type!=='text'||Boolean(n.text)).map(n=>n.content?{...n,content:trimEmpty(n.content)}:n);
 const spaces=(n:RichNode)=>{if(['paragraph','heading'].includes(n.type))n.content=trimEmpty(compactWordSpaces(n.content??[]));else n.content?.forEach(spaces);};nodes.forEach(spaces);

 const compactRules = (children: RichNode[]) => {
  compactManualRuleNeighbors(children);
  for (const child of children) if (child.content) compactRules(child.content);
 };
 compactRules(nodes);
 const group = printConclusion(nodes, firstPrintedConclusionBlock(doc));
 if (group) {
  const {description, heading, body} = group;
  const lastDescription = nodes[description];
  const keep = (n: RichNode) => {
   if (n.type === 'paragraph' || n.type === 'heading') n.attrs = {...n.attrs, keepNext: true};
   n.content?.forEach(keep);
  };
  if (lastDescription?.type === 'table') {
   const row = lastDescription.content?.at(-1);
   if (row) keep(row);
  }
  const start = lastDescription && ['paragraph','heading'].includes(lastDescription.type) ? description : description + 1;
  const explicitBreak = nodes.slice(start, body + 1).some(node => node.attrs?.pageBreakBefore);
  for (let at = start; at <= body; at++) {
   const node = nodes[at];
   node.attrs = {...node.attrs, keepNext: at < body};
   if (at === heading && heading !== body) node.attrs.keepLines = true;
   if (at === body) node.attrs.keepLines = false;
   if (releaseDescriptionKeep && at === description && node.type === 'paragraph') {
    node.attrs.keepNext = false;
    node.attrs.keepLines = false;
   }
   if (at !== start && node.attrs.pageBreakBefore) node.attrs.pageBreakBefore = false;
   if (at === start && explicitBreak && node.type !== 'horizontalRule') node.attrs.pageBreakBefore = true;
  }
 }
 if(group){
  for(let at=group.heading;at<group.end;at++){
   const node=nodes[at];
   node.attrs={...node.attrs,
    keepNext:box?.conclusionFits!==false?at<group.end-1:at<group.body,
    keepLines:!box?.splitConclusionParagraphs?.includes(at)};
  }
 }
 doc.content=nodes;
 return doc;
}
