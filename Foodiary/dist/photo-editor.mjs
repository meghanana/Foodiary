const editor = document.getElementById('imageEditor');
const form = document.getElementById('imageForm');
const fields = form.elements;
const preview = document.getElementById('imageCanvas');
const output = preview.getContext('2d');
const source = document.createElement('canvas');
const sourceContext = source.getContext('2d',{willReadFrequently:true});
const masked = document.createElement('canvas');
const maskedContext = masked.getContext('2d');
const hint = document.getElementById('imageHint');
const error = document.getElementById('imageError');
const controls = document.getElementById('imageControls');
const apply = document.getElementById('applyImage');
const close = document.getElementById('closeImageEditor');
const instruction = 'Drag the image to move it, or use the position sliders.';
let savePhoto;
let ready = false;
let working = false;
let picking = false;
let drag;
let revision = 0;

function updateControls() {
  controls.disabled = !ready || working;
  apply.disabled = !ready || working;
  close.disabled = working;
  document.getElementById('imageColors').hidden = !fields.erase.checked;
  document.getElementById('imageTolerance').hidden = !fields.erase.checked;
  preview.dataset.picking = picking;
}

function frame() {
  const scale = Math.min(preview.width/source.width,preview.height/source.height) * Number(fields.zoom.value)/100;
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    x:(preview.width-width)/2 + Number(fields.panX.value)*preview.width/100,
    y:(preview.height-height)/2 + Number(fields.panY.value)*preview.height/100,
    width,height
  };
}

function eraseColor() {
  const image = sourceContext.getImageData(0,0,source.width,source.height);
  const rgb = fields.color.value.slice(1).match(/../g).map(hex => parseInt(hex,16));
  const tolerance = Number(fields.tolerance.value);
  for (let index = 0; index < image.data.length; index += 4) {
    if (Math.abs(image.data[index]-rgb[0]) <= tolerance &&
        Math.abs(image.data[index+1]-rgb[1]) <= tolerance &&
        Math.abs(image.data[index+2]-rgb[2]) <= tolerance) image.data[index+3] = 0;
  }
  maskedContext.putImageData(image,0,0);
}

function draw() {
  if (!ready) return;
  const {x,y,width,height} = frame();
  output.clearRect(0,0,preview.width,preview.height);
  output.globalAlpha = Number(fields.opacity.value)/100;
  output.drawImage(fields.erase.checked ? masked : source,x,y,width,height);
  output.globalAlpha = 1;
}

function reset() {
  fields.zoom.value = 100;
  fields.panX.value = fields.panY.value = 0;
  fields.opacity.value = 100;
  fields.erase.checked = false;
  fields.color.value = '#ffffff';
  fields.tolerance.value = 20;
  picking = false;
  hint.textContent = instruction;
  updateControls();
  draw();
}

export async function showPhotoEditor({photo,onSave}) {
  if (editor.open) return;
  const version = ++revision;
  savePhoto = onSave;
  ready = working = false;
  error.textContent = '';
  preview.width = preview.height = 440;
  reset();
  editor.showModal();

  try {
    const bitmap = await createImageBitmap(photo);
    try {
      if (version !== revision || !editor.open) return;
      const scale = Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
      preview.width = masked.width = source.width = Math.max(1,Math.round(bitmap.width*scale));
      preview.height = masked.height = source.height = Math.max(1,Math.round(bitmap.height*scale));
      sourceContext.drawImage(bitmap,0,0,source.width,source.height);
      ready = true;
      reset();
    } finally {
      bitmap.close();
    }
  } catch {
    if (version === revision && editor.open) {
      error.textContent = 'Couldn’t open this photo. Try choosing a PNG, JPG, or WebP.';
    }
  }
}

close.onclick = () => { if (!working) editor.close(); };
editor.addEventListener('cancel',event => { if (working) event.preventDefault(); });
editor.addEventListener('close',() => { revision++; drag = null; });
document.getElementById('resetImageAdjustments').onclick = reset;
document.getElementById('pickImageColor').onclick = () => {
  picking = !picking;
  hint.textContent = picking ? 'Tap the part of the photo whose color you want to remove.' : instruction;
  updateControls();
};
form.oninput = event => {
  if (!ready) return;
  if (['erase','color','tolerance'].includes(event.target.name)) {
    if (fields.erase.checked) eraseColor();
    else picking = false;
    updateControls();
  }
  draw();
};

preview.onpointerdown = event => {
  if (!ready || working || event.button !== 0) return;
  const rect = preview.getBoundingClientRect();
  if (picking) {
    const {x,y,width,height} = frame();
    const px = Math.floor(((event.clientX-rect.left)/rect.width*preview.width-x)*source.width/width);
    const py = Math.floor(((event.clientY-rect.top)/rect.height*preview.height-y)*source.height/height);
    if (px < 0 || py < 0 || px >= source.width || py >= source.height) return;
    const pixel = sourceContext.getImageData(px,py,1,1).data;
    if (!pixel[3]) return;
    fields.color.value = '#' + Array.from(pixel.slice(0,3),value => value.toString(16).padStart(2,'0')).join('');
    picking = false;
    hint.textContent = instruction;
    eraseColor();
    updateControls();
    draw();
    return;
  }
  drag = {id:event.pointerId,x:event.clientX,y:event.clientY,panX:Number(fields.panX.value),panY:Number(fields.panY.value)};
  preview.setPointerCapture(event.pointerId);
};
preview.onpointermove = event => {
  if (!drag || drag.id !== event.pointerId) return;
  const rect = preview.getBoundingClientRect();
  fields.panX.value = drag.panX + (event.clientX-drag.x)*100/rect.width;
  fields.panY.value = drag.panY + (event.clientY-drag.y)*100/rect.height;
  draw();
};
preview.onlostpointercapture = () => { drag = null; };

form.onsubmit = async event => {
  event.preventDefault();
  if (!ready || working) return;
  working = true;
  error.textContent = '';
  updateControls();
  try {
    const blob = await new Promise(resolve => preview.toBlob(resolve,'image/webp',0.88));
    if (!blob) throw new Error('Image export failed.');
    await savePhoto(blob);
    editor.close();
  } catch {
    error.textContent = 'Couldn’t save the photo. Try again.';
  } finally {
    working = false;
    updateControls();
  }
};
