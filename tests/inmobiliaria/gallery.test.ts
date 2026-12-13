import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { gallerySlides } from '../../src/lib/inmobiliaria/photos';

test('each rental has only its own slides and all files are present', () => {
  for (const [id,name,folder] of [
    ['5386f1fc-7440-45b0-a418-74086fb5f2f9','Casa Merced','merced'],
    ['9a5b6978-bd41-4058-96fd-dfd954230eff','14 de Julio','julio'],
  ]) {
    const slides = gallerySlides(id,name);
    assert.equal(slides.length,6);
    for (const slide of slides) {
      assert.ok(slide.src.startsWith('/rentals/'+folder+'/'));
      assert.ok(existsSync('public'+slide.src));
    }
  }
  assert.deepEqual(gallerySlides('other','Other'),[]);
});
