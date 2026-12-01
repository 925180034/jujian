import { strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';

export function syntheticWord(type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
  const para = (s: string) => '<w:p><w:r><w:t>' + s + '</w:t></w:r></w:p>';
  const types = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
    '<w:p><w:r><w:t>押金</w:t></w:r><w:del w:id="0" w:author="租客"><w:r><w:delText>两月</w:delText></w:r></w:del><w:ins w:id="1" w:author="租客"><w:r><w:t>一个月</w:t></w:r></w:ins></w:p>' +
    '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="1800"/></w:tblGrid><w:tr><w:tc>' + para('交接日期') + '</w:tc><w:tc>' + para('六月二日') + '</w:tc></w:tr></w:tbl>' +
    '<w:p><w:r><w:pict><v:rect style="width:230pt;height:58pt"><v:imagedata r:id="rIdImage"/></v:rect></w:pict></w:r></w:p><w:sectPr/></w:body></w:document>';
  const bytes = zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(xml),
    'word/media/page.jpg': readFileSync(new URL('./fixtures/contracts/printed-rent.jpg', import.meta.url)),
    'word/_rels/document.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/page.jpg"/></Relationships>'),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') });
  return new File([bytes], '签约稿.docx', { type });
}
