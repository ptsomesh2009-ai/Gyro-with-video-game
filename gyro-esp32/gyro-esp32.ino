// Sky Tilt ESP32 sensor bridge  (classic ESP32 DevKit, 30-pin, CP2102 USB-serial)
// Sensor (HW-833, analog X/Y/Z): X -> GPIO32, Y -> GPIO33, Z -> GPIO35 (input-only), VCC -> 3V3, GND -> GND
// Active buzzer: + -> GPIO25, - -> GND.   No I2C, no Wi-Fi, no Bluetooth.
// Ten LED segments (each with its own series resistor): anodes -> GPIO13,14,16,17,18,19,21,22,23,26;
// all cathodes -> GND. These GPIOs are separate from the sensor and buzzer pins below.
//
// Output (115200 baud, 50 lines/s), readable in Serial Monitor and parsed by the game:
//   X=2048,Y=2051,Z=2290,MOVING=0,STEP=3,DEV=5,T=123456
//   X/Y/Z  raw 12-bit ADC counts (0..4095)     MOVING  1 while a swing is detected (drives the buzzer)
//   STEP   biggest change since the previous sample   DEV  biggest distance from the slow baseline
//   T      millis() – lets the game keep exact sample spacing
// Lines beginning with '#' are diagnostics and are ignored by the game.
//
// IMPORTANT: close Arduino Serial Monitor before playing – only one program can own the COM port.
// Send the character 'b' in Serial Monitor to test the buzzer.
//
// Calibration of the neutral grip is done in the game (Calibrate button). The firmware only needs a
// *relative* motion detector: the baseline below follows slow tilt changes, so a sensor that is simply
// held at an angle (gravity) does not keep MOVING=1 or keep the buzzer going.

const int X_PIN = 32;
const int Y_PIN = 33;
const int Z_PIN = 35;
const int BUZZER_PIN = 25;
const int SEGMENT_PINS[10] = {13, 14, 16, 17, 18, 19, 21, 22, 23, 26};
const int INITIAL_LIVES = 3;

const unsigned long SAMPLE_MS = 20;      // 50 Hz
const int OVERSAMPLE = 4;                // ADC reads averaged per axis (no delays -> fast)

const int MOTION_THRESHOLD = 90;         // counts away from the slow baseline that count as a swing
const int FAST_STEP_THRESHOLD = 45;      // counts between consecutive samples that count as a swing
const float BASE_ALPHA_STILL = 0.03f;    // baseline follow speed while still   (~0.7 s time constant)
const float BASE_ALPHA_MOVING = 0.004f;  // ...while moving (keeps the deviation visible during a swing)
const unsigned long MOVING_HOLD_MS = 120;
const unsigned long BEEP_MS = 80;
const unsigned long BEEP_GAP_MS = 350;

float baseX, baseY, baseZ;
int lastX, lastY, lastZ;
bool haveBase = false;
unsigned long lastSampleAt = 0, movingUntil = 0, lastBeepAt = 0, buzzerOffAt = 0;
bool buzzerOn = false;
int displayLives = INITIAL_LIVES;
char commandBuffer[24];
size_t commandLength = 0;
unsigned long lastBlinkAt = 0;
bool blinkOn = false;

void startBeep(unsigned long now);

void updateLifeDisplay(unsigned long now) {
  if (displayLives <= 0) {
    if (now - lastBlinkAt >= 300) {
      lastBlinkAt = now;
      blinkOn = !blinkOn;
    }
    for (int i = 0; i < 9; i++) digitalWrite(SEGMENT_PINS[i], LOW);
    digitalWrite(SEGMENT_PINS[9], blinkOn ? HIGH : LOW);
    return;
  }

  blinkOn = false;
  // Three lives: all 10 on. Each lost life turns off 3; the tenth is reserved for game-over blink.
  const int litSegments = 1 + 3 * constrain(displayLives, 0, INITIAL_LIVES);
  for (int i = 0; i < 10; i++) digitalWrite(SEGMENT_PINS[i], i < litSegments ? HIGH : LOW);
}

void handleCommand(const char *command) {
  if (command[0] == 'b' && command[1] == '\0') {
    startBeep(millis());
    return;
  }
  if (strncmp(command, "LIVES=", 6) == 0) {
    char *end = nullptr;
    long value = strtol(command + 6, &end, 10);
    if (end != command + 6 && *end == '\0') displayLives = constrain((int)value, 0, INITIAL_LIVES);
  }
}

void readCommands() {
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      commandBuffer[commandLength] = '\0';
      if (commandLength > 0) handleCommand(commandBuffer);
      commandLength = 0;
    } else if (commandLength < sizeof(commandBuffer) - 1) {
      commandBuffer[commandLength++] = c;
    } else {
      commandLength = 0; // discard an overlong command safely
    }
  }
}

int readAverage(int pin) {
  analogRead(pin);                       // dummy read: lets the ADC input settle after a channel switch
  long total = 0;
  for (int i = 0; i < OVERSAMPLE; i++) total += analogRead(pin);
  return (int)(total / OVERSAMPLE);
}

void startBeep(unsigned long now) {
  digitalWrite(BUZZER_PIN, HIGH);
  buzzerOn = true;
  buzzerOffAt = now + BEEP_MS;
  lastBeepAt = now;
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);        // full 0..3.3 V range on the ADC1 pins (32, 33, 35)
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  for (int i = 0; i < 10; i++) {
    pinMode(SEGMENT_PINS[i], OUTPUT);
    digitalWrite(SEGMENT_PINS[i], HIGH); // power-on display: all ten segments lit
  }
  delay(100);
  Serial.println("# Sky Tilt ESP32 ready: 115200 baud, X=GPIO32 Y=GPIO33 Z=GPIO35");
  Serial.println("# Close Serial Monitor before starting the game. Send 'b' to test the buzzer.");
}

void loop() {
  unsigned long now = millis();

  readCommands();
  updateLifeDisplay(now);
  if (buzzerOn && (long)(now - buzzerOffAt) >= 0) {
    digitalWrite(BUZZER_PIN, LOW);
    buzzerOn = false;
  }

  if (now - lastSampleAt < SAMPLE_MS) return;
  lastSampleAt = now;

  int x = readAverage(X_PIN);
  int y = readAverage(Y_PIN);
  int z = readAverage(Z_PIN);

  if (!haveBase) {                       // first sample after boot: start from wherever the sensor is
    baseX = lastX = x;
    baseY = lastY = y;
    baseZ = lastZ = z;
    haveBase = true;
  }

  int step = max(abs(x - lastX), max(abs(y - lastY), abs(z - lastZ)));
  int dev = max(abs(x - (int)baseX), max(abs(y - (int)baseY), abs(z - (int)baseZ)));

  if (dev > MOTION_THRESHOLD || step > FAST_STEP_THRESHOLD) movingUntil = now + MOVING_HOLD_MS;
  bool moving = (long)(movingUntil - now) > 0;

  float a = moving ? BASE_ALPHA_MOVING : BASE_ALPHA_STILL;
  baseX += (x - baseX) * a;
  baseY += (y - baseY) * a;
  baseZ += (z - baseZ) * a;

  if (moving && !buzzerOn && now - lastBeepAt >= BEEP_GAP_MS) startBeep(now);

  Serial.printf("X=%d,Y=%d,Z=%d,MOVING=%d,STEP=%d,DEV=%d,T=%lu\n", x, y, z, moving ? 1 : 0, step, dev, now);

  lastX = x;
  lastY = y;
  lastZ = z;
}
