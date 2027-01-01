import { projectPlot } from './plot-visibility.js';

self.onmessage = ({ data }) => {
  try {
    const paths = projectPlot(data, layer => self.postMessage({ layer }));
    self.postMessage({ paths });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
