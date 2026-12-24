import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource-variable/figtree/wght.css';
import './styles.css';
import { render } from 'preact';
import { App } from './app.tsx';

render(<App />, document.getElementById('app')!);
