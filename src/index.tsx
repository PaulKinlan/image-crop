import { render } from 'preact';
import App from './components/App';
import './style/index.scss';

function mount(): void {
  const root = document.getElementById('app') ?? document.body;
  render(<App />, root);
}

if (import.meta.env.DEV) {
  void import('preact/debug').then(mount);
} else {
  mount();
}
