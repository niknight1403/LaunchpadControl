import { registerRootComponent } from 'expo';
import { NativeModules } from 'react-native';
import App from './App';

// Install the synchronous JSI host object before the first AudioEngine is created.
try {
  NativeModules.AuraCore?.install();
} catch (error) {
  console.warn('AuraGrid native audio initialization failed', error);
}
registerRootComponent(App);
