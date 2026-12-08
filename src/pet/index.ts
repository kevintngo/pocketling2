import type { CreatePetScreen } from '../contract';
import { Screen } from './screen';

export const createPetScreen: CreatePetScreen = (renderer, init) => new Screen(renderer, init).api;
