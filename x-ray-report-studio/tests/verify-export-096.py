import pathlib,re,zipfile,xml.etree.ElementTree as E
import fitz
root=pathlib.Path('test-output/export-096')
counts=dict(A=3,B=8,C=38,D=75,E=8,F=8)
for renderer in [root,root/'word-render']:
 if not renderer.exists():continue
 for name,count in counts.items():
  pdf=fitz.open(renderer/(name+'.pdf'))
  texts=[page.get_text() for page in pdf]
  combined='\n'.join(texts)
  indices=[i for i,t in enumerate(texts) if 'CONC'+name in t]
  assert len(indices)==(2 if name=='D' else 1),(renderer,name,indices)
  if name in 'BC':assert indices[0]>0,(name,'conclusion must move')
  if name=='A':assert indices[0]==0
  for i in range(count):assert f'CONC{name}{i:03}' in combined,(name,i)
  positions=[combined.index(f'CONC{name}{i:03}') for i in range(count)]
  assert positions==sorted(positions)
  assert 'Синтетический' in combined and '01.01.2000' in combined
  assert any('Синтетический' in t and '01.01.2000' in t for t in texts)
  if name=='F':
   assert '0,0' in combined
   assert any(d.get('fill') and d['fill'][0]>.95 and d['fill'][1]>.95 and d['fill'][2]<.05 for page in pdf for d in page.get_drawings())

  for t in texts:
   assert any(marker in t for marker in ['DESC'+name,'CONC'+name,'REC'+name,'Синтетический']),(name,'empty page')
   assert 'Данное заключение' in t,(name,'footer missing')
  assert 'Версия приложения' not in combined
  with zipfile.ZipFile(root/(name+'.docx')) as z:
   xml=E.fromstring(z.read('word/document.xml'))
   ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
   ps=xml.findall('.//w:body/w:p',ns)
   conclusion=[p for p in ps if 'CONC'+name in ''.join(p.itertext())]
   assert len(conclusion)==count
   assert all(p.find('w:pPr/w:keepLines',ns) is not None for p in conclusion)
   assert z.read('word/footer1.xml')
   for p in conclusion[:-1]:
    keep=p.find('w:pPr/w:keepNext',ns)
    if name=='D':assert keep is None or keep.get('{'+ns['w']+'}val') in ('0','false')
    else:assert keep is not None
  print('PASS',renderer.name,name,'pages',len(pdf))
