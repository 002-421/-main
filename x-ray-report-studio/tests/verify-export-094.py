import json,pathlib,re,zipfile,xml.etree.ElementTree as ET
import fitz
root=pathlib.Path('test-output/export-094');metrics=json.loads((root/'metrics.json').read_text());pdf=fitz.open(root/'report.pdf');text='\n'.join(p.get_text() for p in pdf)
assert len(pdf)>=3
for i in range(55):assert f'ПРОВЕРКА094-{i:03}' in text,f'paragraph {i} missing'
assert 'СИНТЕТИЧЕСКОЕ ЗАВЕРШЕНИЕ' in text
assert '0,0' in text
assert any(d.get('fill') and len(d['fill'])==3 and d['fill'][0]>.95 and d['fill'][1]>.95 and d['fill'][2]<.05 for page in pdf for d in page.get_drawings()),'yellow field missing'
assert not any(s in text for s in ['Версия приложения','Администрирование шаблонов','Врач и настройки'])
for page in pdf:
 assert abs(page.rect.width*25.4/72-210)<.3 and abs(page.rect.height*25.4/72-297)<.3
 assert 'ПРОВЕРКА094-' in page.get_text() or 'ЗАКЛЮЧЕНИЕ:' in page.get_text(),'empty body page'
 spans=[span for block in page.get_text('dict')['blocks'] if 'lines' in block for line in block['lines'] for span in line['spans']]
 footer=[span for span in spans if span['size']<=8.2 and span['text'].strip()]
 assert footer,'footer missing'
 top=min(span['bbox'][1] for span in footer)
 assert all(span['bbox'][3]<top for span in spans if span['size']>8.2 and span['text'].strip() and not span['text'].strip().isdigit()),'body/footer overlap'
lines=[d for d in pdf[0].get_drawings() if d['rect'].width>200 and d['rect'].height<2]
assert len(lines)==1,f'first page has {len(lines)} horizontal boundaries'
with zipfile.ZipFile(root/'report.docx') as z:
 doc=ET.fromstring(z.read('word/document.xml'))
 ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'};tag=lambda s:'{'+ns['w']+'}'+s
 section=doc.find('.//w:sectPr',ns);size=section.find('w:pgSz',ns);margins=section.find('w:pgMar',ns)
 width=(int(size.get(tag('w')))-int(margins.get(tag('left')))-int(margins.get(tag('right'))))*25.4/1440
 assert abs(width-metrics['widthMm'])<.3
 assert abs(lines[0]['rect'].width*25.4/72-width)<.3,'actual PDF rule width differs from DOCX text area'
 wordtext=''.join(doc.itertext())
 for i in range(55):assert f'ПРОВЕРКА094-{i:03}' in wordtext
assert len(pdf)==metrics['pages']
print(json.dumps({'status':'PASS','actualPdfPages':len(pdf),'firstPageBoundaries':len(lines),'paragraphs':55,'pdfDocxWidthDifferenceMm':abs(width-metrics['widthMm']),'realWordRendererAvailable':False},ensure_ascii=False))
