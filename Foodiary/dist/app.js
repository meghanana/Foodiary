import { showPhotoEditor } from './photo-editor.mjs?v=2';
import { mapsFields, mapsLink, mapsPoint } from './maps.mjs';

const byId = id => document.getElementById(id);
const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
const samples = [
  {id:'example-matcha',name:'Peach & Petal Café',city:'Boston',cuisine:'Bakery',type:'Café',order:'Iced matcha and an almond croissant',notes:'A café entry with an order worth remembering.',favorite:true},
  {id:'example-ramen',name:'Little Tofu Kitchen',city:'Washington, DC',cuisine:'Japanese',type:'Food place',order:'Spicy miso ramen with tofu',notes:'Extra scallions, please.',favorite:false},
  {id:'example-taco',name:'Lime Blossom Taquería',city:'Boston',cuisine:'Mexican',type:'Food place',order:'Crispy cauliflower tacos',notes:'The lime crema made the dish.',favorite:false}
].map(place => ({...place, example:true, photos:[], added:0}));

const editor = byId('editor');
const form = byId('placeForm');
const textFields = ['name','city','type','cuisine','order','notes','maps','visit'];
const visitLabels = {want:'Want to go',visited:'I’ve been'};
const selectedPlaces = new Set();
let selecting = false;
let visibleIds = [];
const photoUrls = new WeakMap();
const diaryDrafts = new Map();
let activeDiary = null;
let entries = [];
let settings = {};
let section = 'all';
let activeCity = '';
let editing = null;
let draftPhotos = [];
let dialogVersion = 0;
let busy = false;

function openDiary() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('bite-diary',1);
    request.onupgradeneeded = () => request.result.createObjectStore('journal',{keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const database = openDiary();

async function journal(mode, operation) {
  const db = await database;
  return new Promise((resolve,reject) => {
    const tx = db.transaction('journal',mode);
    const request = operation(tx.objectStore('journal'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

const key = value => value.trim().toLocaleLowerCase();
function unique(places, field) {
  const values = new Map();
  for (const place of places) {
    if (place[field]) values.set(key(place[field]),place[field]);
  }
  return Array.from(values.values()).sort((a,b) => a.localeCompare(b));
}

function displayedPlaces() {
  if (settings.hideSamples) return entries;
  const hidden = settings.hiddenExamples || [];
  const favorites = settings.exampleFavorites || {};
  const savedIds = new Set(entries.map(place => place.id));
  return entries.concat(samples.filter(p => !hidden.includes(p.id) && !savedIds.has(p.id)).map(place => ({
    ...place, favorite:favorites[place.id] ?? place.favorite
  })));
}

function chooseSection(next, city = '') {
  section = next;
  activeCity = city;
  render();
}

function appendOptions(target, values, label) {
  const previous = target.value;
  target.replaceChildren();
  if (label) target.append(new Option(label,''));
  for (const value of values) target.append(new Option(value,value));
  if (label && values.includes(previous)) target.value = previous;
}

function render() {
  const places = displayedPlaces();
  const cities = unique(places,'city');
  if (section === 'city' && !cities.some(city => key(city) === key(activeCity))) {
    section = 'all';
    activeCity = '';
  }
  const cuisines = unique(places,'cuisine');
  appendOptions(byId('cuisine'),cuisines,'All cuisines');
  appendOptions(byId('cityOptions'),cities);
  const mobileCity = byId('mobileCity');
  appendOptions(mobileCity,cities,'All cities');
  mobileCity.value = section === 'city' ? cities.find(city => key(city) === key(activeCity)) || '' : '';
  mobileCity.disabled = !cities.length;
  appendOptions(byId('cuisineOptions'),cuisines);

  byId('all').setAttribute('aria-pressed',section === 'all');
  byId('favorites').setAttribute('aria-pressed',section === 'favorites');
  byId('allCount').textContent = places.length;
  byId('favoriteCount').textContent = places.filter(place => place.favorite).length;
  for (const status of Object.keys(visitLabels)) {
    byId(status).setAttribute('aria-pressed',section === status);
    byId(status + 'Count').textContent = places.filter(place => place.visit === status).length;
  }
  byId('hideSamples').hidden = !places.some(place => place.example);
  const cityList = byId('cities');
  cityList.replaceChildren();
  for (const city of cities) {
    const button = document.createElement('button');
    button.className = 'side-button';
    button.innerHTML = icon('pin');
    button.append(document.createTextNode(city));
    button.setAttribute('aria-pressed',section === 'city' && key(activeCity) === key(city));
    const total = document.createElement('span');
    total.textContent = places.filter(place => key(place.city) === key(city)).length;
    button.append(total);
    button.onclick = () => chooseSection('city',city);
    cityList.append(button);
  }
  if (!cities.length) {
    const empty = document.createElement('p');
    empty.className = 'side-empty';
    empty.textContent = 'Your cities will appear here.';
    cityList.append(empty);
  }

  byId('listTitle').textContent = section === 'city' ? activeCity : section === 'favorites' ? 'Favorites' : (visitLabels[section] || 'All places');
  const query = key(byId('search').value);
  const cuisine = key(byId('cuisine').value);
  const type = byId('type').value;
  const visible = places.filter(place =>
    (section !== 'favorites' || place.favorite) &&
    (!visitLabels[section] || place.visit === section) &&
    (section !== 'city' || key(place.city) === key(activeCity)) &&
    (!cuisine || key(place.cuisine) === cuisine) &&
    (!type || place.type === type) &&
    [place.name,place.city,place.cuisine,place.type,place.order,place.notes].some(value => key(value || '').includes(query))
  );
  byId('resultCount').textContent = visible.length + (visible.length === 1 ? ' place' : ' places');
  const cards = byId('cards');
  visibleIds = visible.map(place => place.id);
  cards.replaceChildren(...visible.map(createCard));
  refreshSelection();
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML = '<h3></h3><p></p><button class="primary" type="button"></button>';
    const header = empty.querySelector('h3');
    const description = empty.querySelector('p');
    const action = empty.querySelector('button');
    if (query || cuisine || type) {
      header.textContent = 'No matching places';
      description.textContent = 'Try a different search or clear your filters.';
      action.textContent = 'Clear filters';
      action.onclick = () => { clearFilters(); render(); };
    } else if (visitLabels[section]) {
      header.textContent = 'No places in this list yet';
      description.textContent = 'Open a place and choose its visit status to add it here.';
      action.textContent = 'See all places';
      action.onclick = () => chooseSection('all');
    } else if (section === 'favorites') {
      header.textContent = 'No favorites yet';
      description.textContent = 'Tap the heart on a place you’d love to visit again.';
      action.textContent = 'See all places';
      action.onclick = () => chooseSection('all');
    } else {
      header.textContent = 'Start your food journal';
      description.textContent = 'Add a café or restaurant you want to remember.';
      action.textContent = 'Add a place';
      action.onclick = () => openEditor();
    }
    cards.append(empty);
  }
}

function clearFilters() {
  for (const id of ['search','cuisine','type']) byId(id).value = '';
}

function imageFor(photo, alt) {
  const image = document.createElement('img');
  if (!photoUrls.has(photo)) photoUrls.set(photo,URL.createObjectURL(photo));
  image.src = photoUrls.get(photo);
  image.alt = alt;
  return image;
}

function releasePhoto(photo) {
  if (photoUrls.has(photo)) {
    URL.revokeObjectURL(photoUrls.get(photo));
    photoUrls.delete(photo);
  }
}

function createCard(place) {
  const card = byId('cardTemplate').content.firstElementChild.cloneNode(true);
  const cover = card.querySelector('.card-cover');
  const selection = card.querySelector('.card-selection');
  const checkbox = selection.querySelector('input');
  selection.hidden = !selecting;
  checkbox.dataset.placeId = place.id;
  checkbox.checked = selectedPlaces.has(place.id);
  checkbox.setAttribute('aria-label','Select ' + place.name);
  checkbox.onchange = () => {
    if (checkbox.checked) selectedPlaces.add(place.id);
    else selectedPlaces.delete(place.id);
    refreshSelection();
  };
  cover.setAttribute('aria-label','View ' + place.name);
  if (place.photos.length) cover.append(imageFor(place.photos[0],''));
  else cover.firstElementChild.innerHTML = icon(place.type === 'Café' ? 'cup' : 'food');
  card.querySelector('h3 a').textContent = place.name;
  for (const link of card.querySelectorAll('[data-view]')) {
    link.href = '?place=' + encodeURIComponent(place.id);
    link.onclick = followDiaryLink;
  }
  const city = card.querySelector('.place-city');
  city.innerHTML = icon('pin');
  city.append(document.createTextNode(place.city || 'City to add'));
  card.querySelector('.example').hidden = !place.example;
  card.querySelector('.cuisine-tag').textContent = place.cuisine || 'Cuisine to add';
  card.querySelector('.type-tag').textContent = place.type || 'Type to add';
  if (visitLabels[place.visit]) {
    const badge = card.querySelector('.visit-tag');
    badge.textContent = visitLabels[place.visit];
    badge.dataset.visit = place.visit;
    badge.hidden = false;
  }
  if (place.rating) {
    const rating = card.querySelector('.card-rating');
    rating.hidden = false;
    rating.innerHTML = icon('rating-heart');
    rating.append(document.createTextNode(place.rating + '/5'));
    rating.setAttribute('aria-label','Rating ' + place.rating + ' out of 5');
  }
  if (place.order) {
    card.querySelector('.ordered').hidden = false;
    card.querySelector('.ordered strong').textContent = place.order;
  }
  const favorite = card.querySelector('.favorite');
  favorite.innerHTML = icon('heart');
  favorite.setAttribute('aria-pressed',place.favorite);
  favorite.setAttribute('aria-label','Favorite ' + place.name);
  favorite.onclick = async () => {
    favorite.disabled = true;
    try {
      if (place.example) {
        await saveSettings({...settings,exampleFavorites:{...settings.exampleFavorites,[place.id]:!place.favorite}});
      } else {
        const next = {...place,favorite:!place.favorite};
        await persist(next);
      }
      render();
      const updated = Array.from(byId('cards').querySelectorAll('.favorite'))
        .find(button => button.getAttribute('aria-label') === 'Favorite ' + place.name);
      (updated || byId('favorites')).focus();
    } catch {
      byId('pageError').textContent = 'Couldn’t update this favorite. Try again.';
      favorite.disabled = false;
    }
  };
  return card;
}

function mapsUrl(place) {
  return place.maps || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place.name + ', ' + place.city);
}

function showRoute({focus = true, reset = false} = {}) {
  const route = new URLSearchParams(location.search);
  const id = route.get('place');
  const isDiary = id !== null;
  const isPicker = !isDiary && route.has('pick');
  byId('homePage').hidden = isDiary || isPicker;
  byId('placePage').hidden = !isDiary;
  byId('pickPage').hidden = !isPicker;
  byId('journalTab').setAttribute('aria-current',isPicker ? 'false' : 'page');
  byId('pickTab').setAttribute('aria-current',isPicker ? 'page' : 'false');
  if (isPicker) {
    activeDiary = null;
    document.title = 'Pick for me | Foodiary';
    preparePicker();
    if (focus) byId('pickTitle').focus({preventScroll:true});
    return;
  }
  if (!isDiary) {
    activeDiary = null;
    document.title = 'Foodiary';
    if (focus) byId('listTitle').focus({preventScroll:true});
    return;
  }

  const place = displayedPlaces().find(item => item.id === id);
  activeDiary = place?.id ?? null;
  document.title = place ? place.name + ' | Foodiary' : 'Entry unavailable | Foodiary';
  byId('diaryTitle').textContent = place?.name || 'Entry unavailable';
  byId('missingPlace').hidden = !!place;
  byId('diaryForm').hidden = !place;
  byId('placeAttribution').hidden = true;
  const maps = byId('entryMaps');
  const edit = byId('entryEdit');
  const remove = byId('entryDelete');
  maps.hidden = edit.hidden = !place || place.example;
  remove.hidden = !place;
  byId('diaryVisitControl').hidden = !place;
  byId('diaryVisit').value = place?.visit || '';
  const tags = byId('diaryTags');
  const city = byId('diaryLocation');
  tags.replaceChildren();
  city.replaceChildren();
  if (place) {
    if (place.city) {
      city.innerHTML = icon('pin');
      city.append(document.createTextNode(place.city));
    }
    for (const [value, className] of [[place.cuisine,'cuisine-tag'],[place.type,'type-tag'],[place.example && 'Example','']]) {
      if (!value) continue;
      const tag = document.createElement('span');
      tag.className = className;
      tag.textContent = value;
      tags.append(tag);
    }

    byId('placeAttribution').hidden = place.detailsSource !== 'OpenStreetMap';
    maps.href = mapsUrl(place);
    if (reset) diaryDrafts.delete(id);
    if (!diaryDrafts.has(id)) {
      diaryDrafts.set(id,{order:place.order || '',notes:place.notes || '',rating:place.rating || 0,photos:[...place.photos],pending:false});
    }
    const draft = diaryDrafts.get(id);
    remove.onclick = () => requestDelete(place);
    edit.onclick = () => openEditor({...place,order:draft.order,notes:draft.notes,rating:draft.rating,photos:[...draft.photos]});
    byId('diaryOrder').value = draft.order;
    byId('diaryComments').value = draft.notes;
    renderRating(draft.rating);
    setDiaryStatus(draft.status || '',draft.error);
    updateDiaryControls(draft);
    renderPhotoBoard(place,draft);
  }
  if (focus) byId('diaryTitle').focus({preventScroll:true});
}

function followDiaryLink(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const next = event.currentTarget.href;
  if (next !== location.href) history.pushState(null,'',next);
  showRoute();
  window.scrollTo(0,0);
}

for (const link of document.querySelectorAll('[data-home]')) link.onclick = followDiaryLink;
window.addEventListener('popstate',() => showRoute());

const pickForm = byId('pickForm');
const pickCity = byId('pickCity');
const pickStage = byId('pickStage');
const pickLetter = byId('pickLetter');

function clearPick() {
  byId('pickError').textContent = '';
  byId('pickAnnouncement').textContent = '';
  pickLetter.hidden = true;
  pickStage.classList.remove('opened');
}

function preparePicker() {
  const selected = pickCity.value;
  const cities = [...new Map(entries.filter(place => place.city)
    .map(place => [key(place.city),place.city])).values()].sort((a,b) => a.localeCompare(b));
  pickCity.replaceChildren(new Option('All cities',''),...cities.map(city => new Option(city,key(city))));
  if ([...pickCity.options].some(option => option.value === selected)) pickCity.value = selected;
  clearPick();
}

function pickerPool(places,city,mode) {
  return places.filter(place => {
    if (city && key(place.city || '') !== city) return false;
    if (mode === 'new') return place.visit === 'want';
    if (mode === 'old') return place.visit === 'visited' && place.rating >= 4;
    return true;
  });
}

byId('pickTab').onclick = followDiaryLink;
byId('pickEntry').onclick = followDiaryLink;
pickForm.onchange = clearPick;
pickForm.onsubmit = event => {
  event.preventDefault();
  clearPick();
  const mode = pickForm.elements.pickMode.value;
  const eligible = pickerPool(entries,pickCity.value,mode);
  if (!eligible.length) {
    const city = pickCity.options[pickCity.selectedIndex].text;
    const scope = pickCity.value ? ' in ' + city : '';
    const descriptions = {new:'places on your Want to go list',old:'visited places rated 4 or higher',all:'saved places'};
    byId('pickError').textContent = 'No ' + descriptions[mode] + scope + ' yet.';
    return;
  }
  const place = eligible[Math.floor(Math.random()*eligible.length)];
  byId('pickName').textContent = place.name;
  byId('pickDetails').textContent = [place.city,place.cuisine,place.rating && '♥ ' + place.rating + '/5'].filter(Boolean).join(' · ');
  byId('pickEntry').href = '?place=' + encodeURIComponent(place.id);
  byId('pickMaps').href = mapsUrl(place);
  pickLetter.hidden = false;
  // Restart the animation for repeat picks while keeping the links keyboard-accessible.
  pickStage.getBoundingClientRect();
  pickStage.classList.add('opened');
  byId('pickAnnouncement').textContent = 'Picked ' + place.name + (place.city ? ' in ' + place.city : '') + '.';
  if (matchMedia('(max-width: 720px)').matches && pickStage.getBoundingClientRect().bottom > innerHeight) {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    pickStage.scrollIntoView({behavior,block:'nearest'});
  }
};

function setDiaryStatus(message, error = false) {
  const status = byId('diaryStatus');
  status.textContent = message;
  status.dataset.error = error;
}

function reportDiary(id, draft, message, error = false) {
  draft.status = message;
  draft.error = error;
  if (activeDiary === id) setDiaryStatus(message,error);
}

function updateDiaryControls(draft) {
  for (const id of ['diarySave','diaryUpload','diaryOrder','diaryComments','diaryRating','diaryVisit','entryEdit','entryDelete']) byId(id).disabled = draft.pending;
  for (const button of byId('photoBoard').querySelectorAll('button')) button.disabled = draft.pending;
}

byId('diaryVisit').onchange = async event => {
  const id = activeDiary;
  const draft = diaryDrafts.get(id);
  const place = displayedPlaces().find(item => item.id === id);
  if (!place || !draft || draft.pending) return;
  const select = event.target;
  const visit = select.value;
  draft.pending = true;
  updateDiaryControls(draft);
  try {
    const next = {...place,visit,example:false,added:place.example ? Date.now() : place.added};
    await persist(next);
    reportDiary(id,draft,visitLabels[visit] ? 'Moved to ' + visitLabels[visit] + '.' : 'Visit status cleared.');
    render();
  } catch {
    select.value = place.visit || '';
    reportDiary(id,draft,'Couldn’t update this visit status. Try again.',true);
  } finally {
    draft.pending = false;
    if (activeDiary === id) showRoute({focus:false});
  }
};

const ratingStars = byId('ratingStars');
const clearRating = byId('clearRating');

for (let value = 1; value <= 5; value++) {
  const label = document.createElement('label');
  label.className = 'rating-bubble';
  label.title = 'Rate ' + value + ' out of 5';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'rating';
  input.value = value;
  input.setAttribute('aria-label',label.title);
  label.append(input);
  label.insertAdjacentHTML('beforeend',icon('rating-heart'));
  ratingStars.append(label);
}

function renderRating(rating) {
  for (const input of ratingStars.querySelectorAll('input')) {
    const value = Number(input.value);
    input.checked = value === rating;
    input.parentElement.classList.toggle('filled',value <= rating);
  }
  clearRating.hidden = !rating;
}

function setRating(rating) {
  const draft = diaryDrafts.get(activeDiary);
  if (!draft || draft.pending) return;
  draft.rating = rating;
  renderRating(rating);
  reportDiary(activeDiary,draft,'Unsaved changes');
}

ratingStars.onchange = event => setRating(Number(event.target.value));
clearRating.onclick = () => {
  setRating(0);
  ratingStars.querySelector('input').focus();
};

function photoAdjustButton(index,disabled,action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button photo-adjust';
  button.disabled = disabled;
  button.setAttribute('aria-label','Adjust photo ' + (index + 1));
  button.title = 'Adjust photo';
  button.innerHTML = icon('edit');
  button.onclick = action;
  return button;
}

function adjustDiaryPhoto(place,draft,index) {
  const photo = draft.photos[index];
  showPhotoEditor({photo,onSave:updated => {
    draft.photos[index] = updated;
    if (!place.photos.includes(photo)) releasePhoto(photo);
    if (activeDiary === place.id) renderPhotoBoard(place,draft);
    reportDiary(place.id,draft,'Photo adjusted. Save your entry to keep it.');
  }});
}

function adjustPlacePhoto(index) {
  const photo = draftPhotos[index];
  showPhotoEditor({photo,onSave:updated => {
    draftPhotos[index] = updated;
    if (!editing?.photos.includes(photo)) releasePhoto(photo);
    renderThumbs();
  }});
}

function renderPhotoBoard(place,draft) {
  const board = byId('photoBoard');
  board.replaceChildren();
  byId('boardEmpty').hidden = draft.photos.length > 0;
  for (const [index, photo] of draft.photos.entries()) {
    const frame = document.createElement('figure');
    frame.className = 'pinned-photo';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button';
    remove.disabled = draft.pending;
    remove.setAttribute('aria-label','Remove photo ' + (index + 1));
    remove.innerHTML = icon('close');
    remove.onclick = () => {
      draft.photos.splice(index,1);
      if (!place.photos.includes(photo)) releasePhoto(photo);
      renderPhotoBoard(place,draft);
      reportDiary(place.id,draft,'Unsaved changes');
      (board.children[index]?.querySelector('button') || byId('diaryUpload')).focus();
    };
    const adjust = photoAdjustButton(index,draft.pending,() => adjustDiaryPhoto(place,draft,index));
    frame.append(imageFor(photo,place.name + ' food photo ' + (index + 1)),adjust,remove);
    board.append(frame);
  }
}

for (const [id, field] of [['diaryOrder','order'],['diaryComments','notes']]) {
  byId(id).oninput = event => {
    const draft = diaryDrafts.get(activeDiary);
    if (!draft) return;
    draft[field] = event.target.value;
    reportDiary(activeDiary,draft,'Unsaved changes');
  };
}

byId('diaryUpload').onchange = async event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  const id = activeDiary;
  const draft = diaryDrafts.get(id);
  const place = displayedPlaces().find(item => item.id === id);
  if (!files.length || !draft || !place || draft.pending) return;
  if (draft.photos.length + files.length > 12) {
    reportDiary(id,draft,'You can add up to 12 photos per place.',true);
    return;
  }
  draft.pending = true;
  updateDiaryControls(draft);
  reportDiary(id,draft,'Preparing photos…');
  const results = await Promise.allSettled(files.map(preparePhoto));
  draft.photos.push(...results.filter(result => result.status === 'fulfilled').map(result => result.value));
  draft.pending = false;
  const failed = results.some(result => result.status === 'rejected');
  reportDiary(id,draft,failed ? 'Some photos couldn’t be opened. Try JPG, PNG, or WebP under 30 MB.' : 'Photos added. Save your entry to keep them.',failed);
  if (activeDiary === id) {
    updateDiaryControls(draft);
    renderPhotoBoard(place,draft);
    if (files.length === 1 && !failed) adjustDiaryPhoto(place,draft,draft.photos.length - 1);
  }
};

byId('diaryForm').onsubmit = async event => {
  event.preventDefault();
  const id = activeDiary;
  const draft = diaryDrafts.get(id);
  const place = displayedPlaces().find(item => item.id === id);
  if (!place || !draft || draft.pending) return;
  const next = {...place,example:false,added:place.example ? Date.now() : place.added,
    order:draft.order.trim(),notes:draft.notes.trim(),rating:draft.rating,photos:[...draft.photos]};
  draft.pending = true;
  updateDiaryControls(draft);
  try {
    await persist(next);
    place.photos.filter(photo => !next.photos.includes(photo)).forEach(releasePhoto);
    draft.order = next.order;
    draft.notes = next.notes;
    draft.pending = false;
    reportDiary(id,draft,'Entry saved.');
    render();
    if (activeDiary === id) showRoute({focus:false});
  } catch {
    draft.pending = false;
    reportDiary(id,draft,'Couldn’t save the entry. Check your browser storage and try again.',true);
    if (activeDiary === id) updateDiaryControls(draft);
  }
};

function openEditor(place = null) {
  editing = place;
  draftPhotos = place ? [...place.photos] : [];
  form.reset();
  for (const field of textFields) {
    if (place) form.elements[field].value = place[field] || '';
  }
  form.elements.city.required = !place?.imported;
  form.elements.cuisine.required = !place?.imported;
  if (!place && section === 'city') form.elements.city.value = activeCity;
  byId('editorTitle').textContent = place ? 'Edit place' : 'Add a place';
  byId('deletePlace').hidden = !place;
  byId('formError').textContent = '';
  byId('mapsStatus').textContent = '';
  byId('fillFromMaps').disabled = false;
  editor.showModal();
  renderThumbs();
}

function renderThumbs() {
  const thumbs = byId('thumbs');
  thumbs.replaceChildren();
  draftPhotos.forEach((photo,index) => {
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.setAttribute('aria-label','Remove photo ' + (index + 1));
    remove.innerHTML = icon('close');
    remove.disabled = busy;
    remove.onclick = () => {
      draftPhotos.splice(index,1);
      if (!editing?.photos.includes(photo)) releasePhoto(photo);
      renderThumbs();
    };
    const adjust = photoAdjustButton(index,busy,() => adjustPlacePhoto(index));
    thumb.append(imageFor(photo,'Selected photo ' + (index + 1)),adjust,remove);
    thumbs.append(thumb);
  });
}

function setBusy(value) {
  busy = value;
  byId('save').disabled = value;
  byId('fillFromMaps').disabled = value;
  byId('upload').disabled = value;
  byId('deletePlace').disabled = value;
  for (const button of byId('thumbs').querySelectorAll('button')) button.disabled = value;
}

async function preparePhoto(file) {
  if (!file.type.startsWith('image/') || file.size > 30 * 1024 * 1024) throw new Error('Choose an image under 30 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1,1500 / Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(bitmap.width * scale));
    canvas.height = Math.max(1,Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This image could not be saved.')),'image/webp',0.86));
  } finally {
    bitmap.close();
  }
}

function validateMaps(value) {
  return mapsLink(value)?.url.href || '';
}

async function persist(place) {
  await journal('readwrite',store => store.put(place));
  entries = [place,...entries.filter(entry => entry.id !== place.id)].sort((a,b) => b.added - a.added);
}

async function saveSettings(next) {
  await journal('readwrite',store => store.put({id:'settings',...next}));
  settings = next;
}

byId('upload').onchange = async event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (!files.length) return;
  if (draftPhotos.length + files.length > 12) {
    byId('formError').textContent = 'You can add up to 12 photos per place.';
    return;
  }
  const version = dialogVersion;
  byId('formError').textContent = '';
  setBusy(true);
  const results = await Promise.allSettled(files.map(preparePhoto));
  if (!editor.open || version !== dialogVersion) return;
  for (const result of results) {
    if (result.status === 'fulfilled') draftPhotos.push(result.value);
  }
  if (results.some(result => result.status === 'rejected')) {
    byId('formError').textContent = 'Some photos couldn’t be opened. Try a JPG, PNG, or WebP under 30 MB.';
  }
  setBusy(false);
  renderThumbs();
  if (files.length === 1 && results[0].status === 'fulfilled') adjustPlacePhoto(draftPhotos.length - 1);
};

let mapsRequest;
let mapsUsedType = false;
const mapsInput = byId('mapsInput');
const mapsStatus = byId('mapsStatus');
const fillFromMaps = byId('fillFromMaps');

form.elements.type.addEventListener('change', () => { mapsUsedType = true; });
editor.addEventListener('close', () => {
  mapsRequest?.abort();
  mapsUsedType = false;
});

mapsInput.addEventListener('input', () => {
  mapsRequest?.abort();
  mapsStatus.textContent = '';
  fillFromMaps.disabled = busy;
});

async function fillMapsFields() {
  if (busy || fillFromMaps.disabled) return;
  const value = mapsInput.value.trim();
  if (!value) {
    mapsStatus.textContent = 'Paste a Google Maps link first.';
    return;
  }

  const request = new AbortController();
  mapsRequest = request;
  let details;
  try {
    const link = mapsLink(value);
    fillFromMaps.disabled = true;
    mapsStatus.textContent = 'Reading the Maps link…';
    if (link.short) {
      const response = await fetch('/maps/resolve', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({link:link.url.href}),
        signal:request.signal
      });
      if (!response.ok) throw new Error('Short link could not be opened.');
      const {url} = await response.json();
      details = mapsFields(mapsLink(url).url);
    } else {
      details = mapsFields(link.url);
    }
    if (request.signal.aborted || !editor.open) return;

    const filled = [];
    for (const [field, label] of [['name','place name'],['city','city'],['type','type'],['cuisine','cuisine']]) {
      const input = form.elements[field];
      const canFill = !input.value.trim() || (field === 'type' && !editing && !mapsUsedType);
      if (!canFill || !details[field]) continue;
      input.value = input.maxLength > 0 ? details[field].slice(0,input.maxLength) : details[field];
      if (field === 'type') mapsUsedType = true;
      filled.push(label);
    }
    const missing = ['name','city','cuisine'].some(field => !form.elements[field].value.trim());
    mapsStatus.textContent = filled.length
      ? 'Filled ' + filled.join(', ') + '.' + (missing ? ' Add any missing details below.' : ' Review the details before saving.')
      : 'The link is attached. Fill in any missing details below.';
  } catch (error) {
    if (request.signal.aborted) return;
    mapsStatus.textContent = error.message === 'Paste a Google Maps share link, or leave the field blank.'
      ? error.message : 'Couldn’t read the short link. Try copying the full link from the Maps address bar.';
  } finally {
    if (mapsRequest === request) fillFromMaps.disabled = busy;
  }
}

fillFromMaps.onclick = fillMapsFields;
mapsInput.addEventListener('paste', () => setTimeout(fillMapsFields, 0));

form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  byId('formError').textContent = '';
  const fields = Object.fromEntries(textFields.map(field => [field,form.elements[field].value.trim()]));
  if (!fields.name || (!editing?.imported && (!fields.city || !fields.cuisine))) {
    byId('formError').textContent = 'Enter a place name, city, and cuisine.';
    return;
  }
  try {
    fields.maps = validateMaps(fields.maps);
  } catch {
    byId('formError').textContent = 'Paste a Google Maps share link, or leave the field blank.';
    return;
  }
  const previous = editing;
  const next = {
    ...fields, photos:[...draftPhotos], favorite:previous?.favorite || false, imported:previous?.imported || false,
    id:previous?.id || crypto.randomUUID(), added:previous?.added || Date.now(), rating:previous?.rating || 0, detailsSource:previous?.detailsSource
  };
  setBusy(true);
  try {
    const before = entries.find(place => place.id === next.id);
    await persist(next);
    const removed = new Set([...(editing?.photos || []), ...(before?.photos || [])]);
    for (const photo of removed) {
      if (!next.photos.includes(photo)) releasePhoto(photo);
    }
    setBusy(false);
    editor.close();
    if (activeDiary === next.id) {
      render();
      showRoute({reset:true});
    } else if (!activeDiary) {
      clearFilters();
      chooseSection('all');
      if (!byId('pickPage').hidden) preparePicker();
    }
  } catch {
    setBusy(false);
    byId('formError').textContent = 'This place couldn’t be saved. Check that your browser allows local storage and has enough space.';
  }
};

const moveDialog = byId('moveDialog');
const moveField = byId('moveField');
const moveChoice = byId('moveChoice');
const moveText = byId('moveText');
let moving = false;

function refreshSelection() {
  const toolbar = byId('bulkToolbar');
  const all = byId('selectVisible');
  const visibleSelected = visibleIds.filter(id => selectedPlaces.has(id)).length;
  toolbar.hidden = !selecting;
  byId('selectPlaces').setAttribute('aria-pressed',selecting);
  byId('selectPlaces').textContent = selecting ? 'Done selecting' : 'Select places';
  all.disabled = !visibleIds.length;
  all.checked = !!visibleIds.length && visibleSelected === visibleIds.length;
  all.indeterminate = !!visibleSelected && !all.checked;
  byId('selectionCount').textContent = selectedPlaces.size + ' selected';
  byId('bulkMove').disabled = byId('bulkDelete').disabled = !selectedPlaces.size;
  for (const input of byId('cards').querySelectorAll('.card-selection input')) {
    input.checked = selectedPlaces.has(input.dataset.placeId);
  }
}

function clearSelection() {
  selectedPlaces.clear();
  selecting = false;
}

byId('selectPlaces').onclick = () => {
  if (selecting) clearSelection();
  else selecting = true;
  render();
};

byId('selectVisible').onchange = event => {
  for (const id of visibleIds) {
    if (event.target.checked) selectedPlaces.add(id);
    else selectedPlaces.delete(id);
  }
  refreshSelection();
};

function selectedRecords() {
  return displayedPlaces().filter(place => selectedPlaces.has(place.id));
}

function showMoveChoices() {
  const field = moveField.value;
  const custom = field === 'city' || field === 'cuisine';
  byId('moveTextLabel').hidden = !custom;
  byId('moveChoiceLabel').hidden = custom;
  moveText.required = custom;
  moveText.value = '';
  if (custom) {
    moveText.setAttribute('list',field + 'Options');
    return;
  }
  const options = {
    visit:[['Want to go','want'],['I’ve been','visited'],['Unmarked','']],
    type:[['Café','Café'],['Food place','Food place'],['Unmarked','']],
    favorite:[['Add to Favorites','true'],['Remove from Favorites','false']]
  };
  moveChoice.replaceChildren(...options[field].map(([label,value]) => new Option(label,value)));
}

moveField.onchange = showMoveChoices;
byId('bulkMove').onclick = () => {
  if (!selectedRecords().length) return;
  byId('moveForm').reset();
  byId('moveError').textContent = '';
  showMoveChoices();
  moveDialog.showModal();
};
byId('cancelMove').onclick = () => { if (!moving) moveDialog.close(); };
moveDialog.addEventListener('cancel',event => { if (moving) event.preventDefault(); });

byId('moveForm').onsubmit = async event => {
  event.preventDefault();
  if (moving) return;
  const places = selectedRecords();
  if (!places.length) { moveDialog.close(); return; }
  const field = moveField.value;
  const value = field === 'city' || field === 'cuisine' ? moveText.value.trim() :
    field === 'favorite' ? moveChoice.value === 'true' : moveChoice.value;
  if ((field === 'city'||field === 'cuisine') && !value) {
    byId('moveError').textContent = 'Enter a name for the category.';
    return;
  }
  const updated = [];
  const confirm = byId('confirmMove');
  const cancel = byId('cancelMove');
  moving = confirm.disabled = cancel.disabled = true;
  byId('moveError').textContent = '';
  try {
    await journal('readwrite',store => {
      let last;
      for (const place of places) {
        const request = store.get(place.id);
        request.onsuccess = () => {
          const current = request.result || (place.example ? place : null);
          if (!current || current[field] === value) return;
          const next = {...current,[field]:value,example:false,added:current.example ? Date.now() : current.added};
          store.put(next);
          updated.push(next);
        };
        last = request;
      }
      return last;
    });
    const changes = new Map(updated.map(place => [place.id,place]));
    entries = [...updated,...entries.filter(place => !changes.has(place.id))].sort((a,b) => b.added - a.added);
    clearSelection();
    moveDialog.close();
    render();
    byId('selectPlaces').focus();
    byId('journalStatus').textContent = updated.length
      ? 'Updated ' + updated.length + (updated.length === 1 ? ' place.' : ' places.')
      : 'The selected places are already in that category.';
  } catch {
    byId('moveError').textContent = 'Couldn’t move these places. Try again.';
  } finally {
    moving = confirm.disabled = cancel.disabled = false;
  }
};

const deleteDialog = byId('deleteDialog');
let deleteTargets = [];
let deleting = false;

function requestDelete(...places) {
  if (!places.length || deleting || deleteDialog.open) return;
  deleteTargets = places;
  const [first] = places;
  const multiple = places.length > 1;
  byId('deleteTitle').textContent = multiple ? 'Delete selected places?' : 'Delete restaurant?';
  byId('confirmDelete').textContent = multiple ? 'Delete ' + places.length + ' places' : 'Delete restaurant';
  byId('deleteError').textContent = '';
  byId('deleteMessage').textContent = multiple
    ? 'This will permanently remove ' + places.length + ' places and their diary entries, including any photos.'
    : first.example ? 'Remove “' + first.name + '” from your journal?'
    : 'This will permanently delete “' + first.name + '” and its diary entry, including any photos.';
  deleteDialog.showModal();
}

byId('deletePlace').onclick = () => { if (editing) requestDelete(editing); };
byId('bulkDelete').onclick = () => requestDelete(...selectedRecords());
byId('cancelDelete').onclick = () => { if (!deleting) deleteDialog.close(); };
deleteDialog.addEventListener('cancel', event => { if (deleting) event.preventDefault(); });

async function deleteRestaurants(ids) {
  let updatedSettings;
  const samplesToHide = samples.filter(sample => ids.has(sample.id)).map(sample => sample.id);
  await journal('readwrite',store => {
    let last;
    for (const id of ids) last = store.delete(id);
    if (!samplesToHide.length) return last;
    const request = store.get('settings');
    request.onsuccess = () => {
      const saved = request.result || {};
      const hiddenExamples = [...new Set([...(saved.hiddenExamples || []),...samplesToHide])];
      updatedSettings = {...saved,id:'settings',hiddenExamples};
      store.put(updatedSettings);
    };
    return request;
  });
  if (updatedSettings) settings = updatedSettings;
}

byId('deleteForm').onsubmit = async event => {
  event.preventDefault();
  if (deleting || !deleteTargets.length) return;
  const places = deleteTargets;
  const ids = new Set(places.map(place => place.id));
  const cancel = byId('cancelDelete');
  const confirm = byId('confirmDelete');
  deleting = cancel.disabled = confirm.disabled = true;
  byId('deleteError').textContent = '';
  try {
    await deleteRestaurants(ids);
    for (const place of places) {
      const saved = entries.find(entry => entry.id === place.id);
      const draft = diaryDrafts.get(place.id);
      new Set([...place.photos,...(saved?.photos || []),...(draft?.photos || [])]).forEach(releasePhoto);
      diaryDrafts.delete(place.id);
    }
    entries = entries.filter(entry => !ids.has(entry.id));
    deleteTargets = [];
    deleteDialog.close();
    if (editor.open && ids.has(editing?.id)) editor.close();
    if (selecting) clearSelection();
    render();
    if (ids.has(activeDiary)) {
      history.replaceState(null,'',location.pathname);
      showRoute();
    } else {
      byId('selectPlaces').focus();
    }
    byId('journalStatus').textContent = places.length === 1
      ? 'Deleted “' + places[0].name + '”.' : 'Deleted ' + places.length + ' places.';
  } catch {
    byId('deleteError').textContent = 'Couldn’t delete the selected places. Try again.';
  } finally {
    deleting = cancel.disabled = confirm.disabled = false;
  }
};

byId('hideSamples').onclick = async () => {
  try {
    await saveSettings({...settings,hideSamples:true});
    render();
  } catch {
    byId('pageError').textContent = 'Couldn’t hide the examples. Try again.';
  }
};
editor.addEventListener('cancel',event => { if (busy) event.preventDefault(); });
editor.addEventListener('close',() => {
  dialogVersion++;
  for (const photo of draftPhotos) {
    if (!entries.some(place => place.photos.includes(photo)) &&
      !Array.from(diaryDrafts.values()).some(draft => draft.photos.includes(photo))) releasePhoto(photo);
  }
  draftPhotos = [];
  setBusy(false);
});
document.querySelector('[data-close]').onclick = () => { if (!busy) editor.close(); };
document.querySelector('[data-add]').onclick = () => openEditor();
byId('all').onclick = () => chooseSection('all');
byId('mobileCity').onchange = event => {
  const city = event.target.value;
  chooseSection(city ? 'city' : 'all',city);
};
byId('favorites').onclick = () => chooseSection('favorites');
for (const status of Object.keys(visitLabels)) byId(status).onclick = () => chooseSection(status);
byId('search').oninput = render;
byId('type').onchange = render;
byId('cuisine').onchange = render;

async function start() {
  try {
    const records = await journal('readonly',store => store.getAll());
    settings = records.find(record => record.id === 'settings') || {};
    entries = records.filter(record => record.id !== 'settings').sort((a,b) => b.added - a.added);
  } catch {
    byId('pageError').textContent = 'This browser couldn’t open diary storage. Allow browser storage to save your own places.';
  }
  render();
  showRoute({focus:false});
}
start();

function csvRows(content) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  const source = content.replace(/^\uFEFF/,'');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        value += '"';
        index++;
      } else if (quoted || !value) {
        quoted = !quoted;
      } else {
        value += char;
      }
    } else if (!quoted && char === ',') {
      row.push(value);
      value = '';
    } else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && source[index + 1] === '\n') index++;
      rows.push([...row,value]);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error('This CSV has an unfinished quoted field.');
  if (row.length || value) rows.push([...row,value]);
  return rows;
}

const importFields = ['city','cuisine','type'];
const needsDetails = place => place.maps && importFields.some(field => !place[field]);

function importPlaces(content) {
  const rows = csvRows(content);
  const normalize = value => key(value).replace(/[_-]+/g,' ');
  const titleHeaders = ['title','name','item title','saved item title'];
  const urlHeaders = ['url','link','item url','saved item url'];
  const headerIndex = rows.findIndex(row => {
    const columns = row.map(normalize);
    return columns.some(name => titleHeaders.includes(name)) && columns.some(name => urlHeaders.includes(name));
  });
  if (headerIndex < 0) throw new Error('Choose a Google Takeout Saved list CSV with Title and URL columns.');
  const columns = rows[headerIndex].map(normalize);
  const column = names => columns.findIndex(name => names.includes(name));
  const titleIndex = column(titleHeaders);
  const urlIndex = column(urlHeaders);
  const noteIndex = column(['note','notes','item note']);
  const commentIndex = column(['comment','comments']);
  const cityIndex = column(['city','locality','town']);
  const cuisineIndex = column(['cuisine','food cuisine']);
  const typeIndex = column(['type','place type']);
  const visitIndex = column(['visit status','visit']);
  const saved = new Map(entries.filter(place => place.maps).map(place => [place.maps,place]));
  const seen = new Set();
  const imported = [];
  let skipped = 0;
  const city = byId('importCity').value.trim();
  const visit = byId('importVisit').value;
  for (const row of rows.slice(headerIndex + 1)) {
    if (!row.some(value => value.trim())) continue;
    try {
      const cell = index => (row[index] || '').trim();
      const name = cell(titleIndex).slice(0,120);
      const maps = validateMaps(cell(urlIndex));
      const existing = saved.get(maps);
      if (!name || !maps || maps.length > 2048 || seen.has(maps) || (existing && !needsDetails(existing))) {
        skipped++;
        continue;
      }
      seen.add(maps);
      const rawType = key(cell(typeIndex));
      const type = /^(?:caf[eé]|coffee shop)$/.test(rawType) ? 'Café' :
        /^(?:food place|restaurant|fast food|bakery)$/.test(rawType) ? 'Food place' : '';
      const rawVisit = key(cell(visitIndex));
      const rowVisit = /^(?:want|want to go)$/.test(rawVisit) ? 'want' :
        /^(?:visited|been|i.ve been)$/.test(rawVisit) ? 'visited' : '';
      const place = existing || {
        id:crypto.randomUUID(), name, maps, notes:[cell(noteIndex),cell(commentIndex)].filter(Boolean).join('\n').slice(0,2000),
        order:'', photos:[], favorite:true, imported:true, added:Date.now()
      };
      imported.push({place:{
        ...place, city:place.city || cell(cityIndex).slice(0,90) || city,
        cuisine:place.cuisine || cell(cuisineIndex).slice(0,90),type:place.type || type,
        visit:existing ? existing.visit : rowVisit || visit
      },isNew:!existing});
    } catch {
      skipped++;
    }
  }
  return {imported,skipped};
}

const importer = byId('importer');
let importing = false;
let lookupController;
let suggestedCity = '';

function setImportBusy(value) {
  importing = value;
  for (const id of ['importSubmit','fillExisting','csvFile','importCity','importVisit','useListCity','closeImport']) byId(id).disabled = value;
  byId('skipLookup').hidden = !value;
  byId('skipLookup').disabled = false;
}

byId('openImport').onclick = () => {
  byId('importForm').reset();
  byId('importError').textContent = '';
  byId('importProgress').textContent = '';
  byId('useListCity').hidden = true;
  byId('fillExisting').hidden = !entries.some(place => place.imported && needsDetails(place));
  suggestedCity = '';
  importer.showModal();
};
byId('closeImport').onclick = () => { if (!importing) importer.close(); };
importer.addEventListener('cancel',event => { if (importing) event.preventDefault(); });

byId('csvFile').onchange = event => {
  const list = (event.target.files[0]?.name || '').replace(/\.csv$/i,'').replace(/[_-]+/g,' ').trim();
  const generic = /(?:favorites|favourites|saved|starred|places|restaurants|caf[eé]s|want|been|visited|takeout|list|food)/i;
  suggestedCity = /^[\p{L}][\p{L}\p{M} .']{1,44}$/u.test(list) && !generic.test(list)
    ? list.replace(/(^|\s)\p{L}/gu,letter => letter.toUpperCase()) : '';
  byId('useListCity').hidden = !suggestedCity;
  byId('useListCity').textContent = suggestedCity ? 'Use “' + suggestedCity + '” as the city' : '';
  if (/want to go/i.test(list)) byId('importVisit').value = 'want';
  if (/^(?:visited|i.ve been|been)$/i.test(list)) byId('importVisit').value = 'visited';
};
byId('useListCity').onclick = () => {
  if (suggestedCity) byId('importCity').value = suggestedCity;
};
byId('skipLookup').onclick = () => {
  lookupController?.abort();
  byId('skipLookup').disabled = true;
};

async function fillDetails(items,signal) {
  const candidates = [];
  for (let index = 0; index < items.length; index += 6) {
    const group = items.slice(index,index+6);
    const resolved = await Promise.all(group.map(async item => {
      const place = item.place;
      let link = mapsLink(place.maps);
      if (link.short && needsDetails(place) && !signal.aborted) {
        try {
          const response = await fetch('/maps/resolve',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({link:link.url.href}),signal
          });
          if (response.ok) link = mapsLink((await response.json()).url);
        } catch {
          // The CSV entry is still usable if a short link cannot be expanded.
        }
      }
      const details = mapsFields(link.url);
      for (const field of importFields) place[field] ||= details[field] || '';
      const point = mapsPoint(link.url);
      return {place,point,name:details.city ? details.name : place.name};
    }));
    candidates.push(...resolved.filter(item => needsDetails(item.place)));
  }
  for (let index = 0; index < candidates.length && !signal.aborted; index += 6) {
    byId('importProgress').textContent = 'Looking up missing details (' + (index + 1) + '–' + Math.min(index+6,candidates.length) + ' of ' + candidates.length + ')…';
    const batch = candidates.slice(index,index+6);
    try {
      const response = await fetch('/maps/details',{
        method:'POST',headers:{'Content-Type':'application/json'},signal,
        body:JSON.stringify({places:batch.map(({name,point,place}) => ({name,point,city:place.city}))})
      });
      if (!response.ok) return !signal.aborted;
      const {results,unavailable} = await response.json();
      if (!Array.isArray(results) || results.length !== batch.length) return true;
      batch.forEach(({place},i) => {
        for (const field of importFields) {
          if (place[field] || !results[i][field]) continue;
          place[field] = results[i][field];
          place.detailsSource = 'OpenStreetMap';
        }
      });
      if (unavailable) return true;
    } catch {
      return !signal.aborted;
    }
  }
  return false;
}

async function saveImported(items) {
  const db = await database;
  const saved = [];
  await new Promise((resolve,reject) => {
    const tx = db.transaction('journal','readwrite');
    const store = tx.objectStore('journal');
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
    for (const {place,isNew} of items) {
      if (isNew) {
        store.put(place);
        saved.push(place);
        continue;
      }
      const request = store.get(place.id);
      request.onsuccess = () => {
        const latest = request.result;
        if (!latest) return;
        const next = {...latest};
        for (const field of importFields) next[field] ||= place[field];
        if (!importFields.some(field => (next[field] || '') !== (latest[field] || ''))) return;
        if (place.detailsSource) next.detailsSource = place.detailsSource;
        store.put(next);
        saved.push(next);
      };
    }
  });
  const updated = new Map(saved.map(place => [place.id,place]));
  entries = [...saved,...entries.filter(place => !updated.has(place.id))].sort((a,b) => b.added - a.added);
  return saved;
}

async function enrichImport(getItems, showFavorites) {
  if (importing) return;
  byId('importError').textContent = '';
  byId('importProgress').textContent = 'Reading place details…';
  setImportBusy(true);
  lookupController = new AbortController();
  const {signal} = lookupController;
  try {
    const {imported,skipped} = await getItems();
    if (!imported.length) throw new Error('No new or incomplete places were found in this list.');
    const unavailable = await fillDetails(imported,signal);
    byId('importProgress').textContent = 'Saving your places…';
    byId('skipLookup').disabled = true;
    const saved = await saveImported(imported);
    importer.close();
    clearFilters();
    if (showFavorites) {
      if (!byId('placePage').hidden || !byId('pickPage').hidden) {
        history.pushState(null,'',location.pathname);
        showRoute();
      }
      chooseSection('favorites');
    } else render();
    if (activeDiary) showRoute({focus:false});
    const added = imported.filter(item => item.isNew).length;
    const updated = saved.length - added;
    const incomplete = imported.filter(item => needsDetails(item.place)).length;
    const message = [];
    if (added) message.push('Imported ' + added + (added === 1 ? ' place.' : ' places.'));
    if (updated) message.push('Updated ' + updated + (updated === 1 ? ' saved place.' : ' saved places.'));
    if (!saved.length) message.push('No new details were found.');
    if (incomplete) message.push(incomplete + (incomplete === 1 ? ' place still has' : ' places still have') + ' missing details.');
    if (skipped) message.push('Skipped ' + skipped + (skipped === 1 ? ' duplicate or unsupported row.' : ' duplicate or unsupported rows.'));
    if (unavailable) message.push('The place lookup was temporarily unavailable.');
    if (showFavorites || !activeDiary) byId('journalStatus').textContent = message.join(' ');
    else setDiaryStatus(message.join(' '));
  } catch (error) {
    byId('importError').textContent = error.message || 'The list couldn’t be saved.';
  } finally {
    setImportBusy(false);
    byId('importProgress').textContent = '';
  }
}

byId('importForm').onsubmit = event => {
  event.preventDefault();
  const file = byId('csvFile').files[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    byId('importError').textContent = 'Choose a list CSV smaller than 10 MB.';
    return;
  }
  enrichImport(async () => importPlaces(await file.text()),true);
};

byId('fillExisting').onclick = () => enrichImport(() => ({
  imported:entries.filter(place => place.imported && needsDetails(place)).map(place => ({place:{...place},isNew:false})),
  skipped:0
}),false);
