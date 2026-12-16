"""Builds sample inputs for the end-to-end run: python3 tests/gen_fixtures.py"""
import os, re
from reportlab import rl_config
rl_config.useA85 = 0  # plain DCT images like most real PDFs
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw, ImageFont
import docx, openpyxl
from pptx import Presentation
from pptx.util import Inches, Pt

out = os.path.join(os.path.dirname(__file__), 'fixtures')

def photo(path, color, text):
    im = Image.new('RGB', (1200, 800), color)
    d = ImageDraw.Draw(im)
    for i in range(0, 1200, 40):
        d.line([(i, 0), (1200 - i, 800)], fill=(255, 255, 255), width=2)
    d.text((60, 60), text, fill=(0, 0, 0))
    im.save(path, quality=95)
photo(f'{out}/photo1.jpg', (200, 120, 90), 'photo one')
photo(f'{out}/photo2.jpg', (80, 140, 200), 'photo two')
Image.open(f'{out}/photo1.jpg').save(f'{out}/photo1.png')

def sample(path, title, pages=3, extra=''):
    c = canvas.Canvas(path, pagesize=A4)
    c.setTitle(title)
    for p in range(1, pages + 1):
        c.setFont('Helvetica-Bold', 24); c.drawString(72, 780, f'{title} heading {p}')
        c.setFont('Helvetica', 11)
        y = 745
        for line in [f'This is the opening paragraph of page {p}. It talks about invoices, totals and the quarterly report.',
                     'A second sentence continues the same paragraph so the converter can join lines together.']:
            c.drawString(72, y, line); y -= 15
        y -= 14
        c.setFont('Helvetica-Bold', 14); c.drawString(72, y, f'Section {p}.1'); y -= 22
        c.setFont('Helvetica', 11)
        for it in ['- first bullet item', '- second bullet item']:
            c.drawString(80, y, it); y -= 15
        y -= 15
        for row in [('Item', 'Qty', 'Price'), ('Apples', '10', '2.50'), ('Pears', '4', '3.75'), ('Plums', '22', '1.20')]:
            c.drawString(72, y, row[0]); c.drawString(250, y, row[1]); c.drawString(350, y, row[2]); y -= 16
        c.drawImage(ImageReader(f'{out}/photo1.jpg'), 72, 300, width=300, height=200)
        c.linkURL('https://example.com', (72, 250, 200, 262))
        c.drawString(72, 252, f'Visit example.com page {p} {extra}')
        c.showPage()
    c.save()
sample(f'{out}/a.pdf', 'Alpha')
sample(f'{out}/b.pdf', 'Beta', 2)
sample(f'{out}/a2.pdf', 'Alpha', 3, 'CHANGED TEXT')

# scanned: render a.pdf page 1 into an image-only pdf
import pypdfium2 as pdfium
pdf = pdfium.PdfDocument(f'{out}/a.pdf')
bm = pdf[0].render(scale=2.2).to_pil().convert('L')
bm.save(f'{out}/scan.png')
bm.convert('RGB').save(f'{out}/scan.pdf', resolution=158)

# form
c = canvas.Canvas(f'{out}/form.pdf', pagesize=A4)
c.drawString(72, 780, 'Name'); c.acroForm.textfield(name='fullname', x=140, y=770, width=200, height=20)
c.drawString(72, 740, 'Agree'); c.acroForm.checkbox(name='agree', x=140, y=735, size=16)
c.save()

d = docx.Document()
d.add_heading('Quarterly report', 0)
d.add_paragraph('First paragraph with some text for the converter to carry over.')
d.add_heading('Details', 1)
d.add_paragraph('A bullet', style='List Bullet'); d.add_paragraph('Another bullet', style='List Bullet')
t = d.add_table(rows=2, cols=2); t.cell(0, 0).text = 'Name'; t.cell(0, 1).text = 'Value'; t.cell(1, 0).text = 'Alpha'; t.cell(1, 1).text = '42'
d.save(f'{out}/sample.docx')

wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Sales'
ws.append(['Region', 'Units', 'Revenue']); ws.append(['North', 10, 1250.5]); ws.append(['South', 7, 900]); ws.append(['East', 3, 410.25])
ws2 = wb.create_sheet('Notes'); ws2.append(['Text']); ws2.append(['Hello'])
wb.save(f'{out}/sample.xlsx')

pr = Presentation()
s = pr.slides.add_slide(pr.slide_layouts[5]); s.shapes.title.text = 'Deck title'
tb = s.shapes.add_textbox(Inches(1), Inches(2), Inches(6), Inches(1)); tb.text_frame.text = 'Slide body text here'
s.shapes.add_picture(f'{out}/photo2.jpg', Inches(1), Inches(3.2), width=Inches(3))
s2 = pr.slides.add_slide(pr.slide_layouts[5]); s2.shapes.title.text = 'Second slide'
pr.save(f'{out}/sample.pptx')
open(f'{out}/page.html', 'w').write('<html><body><h1>Hello page</h1><p>This is <b>bold</b> and <i>italic</i> with a <a href="https://x.y">link</a>.</p><ul><li>One</li><li>Two</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><p>Unicode: \u0928\u092e\u0938\u094d\u0924\u0947 world, caf\u00e9</p></body></html>')
# damaged pdf: chop the tail
data = open(f'{out}/b.pdf', 'rb').read()
data = re.sub(rb'startxref\s+\d+', b'startxref\n9999999', data)
open(f'{out}/broken.pdf', 'wb').write(data.replace(b'/Type /Page', b'/Type /Pagx', 1))
print('fixtures ok')
