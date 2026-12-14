# Sky Tilt — Gyro Plane Game

This folder is a standalone copy of the plane game only. It includes the browser game, ESP32 firmware, aircraft models, bundled Three.js runtime/loader, plane-game test, and license/attribution files. It does not include the Fruit Swipe game or its fruit/katana images.

## Run the game

1. Run `run-gyro.bat` and leave its window open.
2. Open <http://127.0.0.1:8001/plane-game.html> in Chrome or Edge.
3. Choose a model in the **Aircraft** panel; adjust yaw, pitch, and roll. Settings are saved per aircraft.
4. Click **Connect ESP32**. Hold the sensor flat and still for about 1.5 seconds while calibration completes. Keyboard controls work without an ESP32: arrows or WASD fly, Space starts, and P pauses.

## ESP32 wiring

- Sensor X → GPIO32, Y → GPIO33, Z → GPIO35; VCC → 3V3; GND → GND.
- Active buzzer + → GPIO25; − → GND.
- Ten individual LED segments: anodes through separate current-limiting resistors to GPIO13, 14, 16, 17, 18, 19, 21, 22, 23, and 26; cathodes → GND. This assumes a classic ESP32 DevKit/ESP32-WROOM board. GPIO16/17 may be reserved on some PSRAM boards.
- Close Arduino Serial Monitor before connecting the game. The display starts with ten segments lit; each lost life turns off three, and the final segment blinks after game over until restart.

Upload `gyro-esp32/gyro-esp32.ino` using Arduino IDE with **ESP32 Dev Module** selected at 115200 baud.

## Aircraft

The Aircraft panel offers AeroPlane, Biplane, and F-35A Lightning II. The biplane's included animation is played for its rotating propeller. The F-35 is a jet and has no propeller.

## Tests

`tests/plane.test.js` is the plane-game UI/logic test. It requires Node.js and `jsdom`.

## License and credits

The original project source and documentation are under Apache-2.0; see `LICENSE`. Aircraft models have separate upstream licenses and attribution; see `ASSET_ATTRIBUTION.md`. Three.js has its own MIT license in `vendor/THREE-LICENSE.txt`.
