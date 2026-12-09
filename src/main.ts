import { App } from './app/app';
import { Device } from './device/device';
import { createPetScreen } from './pet/index';

const app = new App();
const device = new Device(document.getElementById('stage') as HTMLCanvasElement);
device.setCharms(app.settings.charms);
await device.load(new URL('assets/pocketling.glb', document.baseURI).href);
const { look, scene } = app.settings;
const pet = createPetScreen(device.renderer, { look, scene });
device.setPet(pet);
app.attach(device, pet);
device.start();
