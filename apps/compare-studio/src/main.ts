import './styles.css';
import { CompareStudioApp } from './studio/CompareStudioApp';

const root = document.querySelector<HTMLDivElement>('#app');

if (!root) {
  throw new Error('Missing #app root');
}

const app = new CompareStudioApp(root);
app.mount();
