"""Generate printable, known-input test cards; these are not camera observations."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def make_cards(directory: Path):
    directory.mkdir(parents=True,exist_ok=True)
    font_path=Path('C:/Windows/Fonts/arialbd.ttf')
    font=ImageFont.truetype(str(font_path),330)
    for digit in ('6','7'):
        im=Image.new('RGB',(800,800),'white')
        draw=ImageDraw.Draw(im)
        draw.ellipse((80,80,720,720),outline=(80,80,80),width=6)
        draw.text((400,400),digit,font=font,fill='black',anchor='mm')
        im.save(directory/f'digit-{digit}.png')
    board=Image.new('RGB',(1600,800),'white')
    for index,digit in enumerate(('6','7')):
        with Image.open(directory/f'digit-{digit}.png') as card:
            board.paste(card,(index*800,0))
    board.save(directory/'floors-6-7.png')
    for color,value in [('red',(220,25,35)),('blue',(25,65,220)),('yellow',(245,210,20))]:
        Image.new('RGB',(800,800),value).save(directory/f'color-{color}.png')
    return directory


if __name__=='__main__':
    print(make_cards(Path(__file__).resolve().parents[3]/'artifacts'/'recognition-tests'))
