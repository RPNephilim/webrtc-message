import { app, BrowserWindow, desktopCapturer, session} from 'electron'
import path from 'path'
import { use } from 'react';

type test = string;

app.on('ready', () => {
  const configuration = {
    width: 1920,
    height: 1080,
  }
  const mainWindow = new BrowserWindow(configuration);

  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      // Grant access to the first screen found.
      callback({ video: sources[0], audio: 'loopback' })
    })
    // If true, use the system picker if available.
    // Note: this is currently experimental. If the system picker
    // is available, it will be used and the media request handler
    // will not be invoked.
  }, { useSystemPicker: true });

  mainWindow.loadFile(path.join(app.getAppPath(), '/dist-react/index.html'));
});