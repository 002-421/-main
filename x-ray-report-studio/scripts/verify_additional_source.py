"""Compare the reviewed JSON to the source XLSX using only the Python standard library."""
import json, sys, zipfile, xml.etree.ElementTree as ET
ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(sys.argv[1]) as archive:
 strings=[]
 if 'xl/sharedStrings.xml' in archive.namelist():
  strings=[''.join(node.itertext()) for node in ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('s:si',ns)]
 def rows(sheet):
  result=[]
  for row in ET.fromstring(archive.read('xl/worksheets/sheet'+str(sheet)+'.xml')).findall('.//s:sheetData/s:row',ns):
   values={}
   for cell in row.findall('s:c',ns):
    ref=cell.attrib['r']; column=''.join(c for c in ref if c.isalpha())
    if cell.attrib.get('t')=='inlineStr':value=''.join(cell.find('s:is',ns).itertext())
    else:
     value=cell.findtext('s:v','',ns)
     if cell.attrib.get('t')=='s':value=strings[int(value)]
    values[column]=value
   result.append(values)
  return result
 descriptions=rows(1)[1:];fields=rows(2)[1:]
data=json.load(open(sys.argv[2],encoding='utf-8'))
assert len(descriptions)==len(data['entries'])==data['entry_count']
by_id={row['F']:row for row in descriptions}
all_fields={}
for row in fields:all_fields[(row['A'],int(row['D']))]=row
for entry in data['entries']:
 row=by_id[entry['id']]
 assert [row.get(k,'') for k in ['A','B','C','D']]==[entry['level1'],entry['level2'],entry['level3'],entry['text']],entry['id']
 assert int(row['E'])==len(entry['editable_fields']),entry['id']
 for index,field in enumerate(entry['editable_fields'],1):
  source=all_fields[(entry['id'],index)]
  assert [source['E'],source['F'],int(source['G']),int(source['H'])]==[field['type'],field['text'],field['start'],field['end']],field['id']
  assert entry['text'][field['start']:field['end']]==field['text'],field['id']
assert len(fields)==sum(len(entry['editable_fields']) for entry in data['entries'])
print('SOURCE VERIFIED entries='+str(len(descriptions))+' fields='+str(len(fields)))
