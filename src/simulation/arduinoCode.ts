import { LabSimulationState } from './circuitPhysics';

export const DEFAULT_ARDUINO_INO = `/*
 * ============================================================================
 * ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
 * Dosya: enes_robotik_kol.ino
 * Hedef MCU: Arduino Mega 2560 Rev3 + CNC Shield v3 + 3x A4988 + MG996R
 * Baş Mimar & Tek Sahibi: Enes Öztürk
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <Servo.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

// --- GERÇEK PINOUT TANIMLARI (ARDUINO MEGA 2560 + CNC SHIELD v3) ---
#define X_STEP_PIN      2
#define Y_STEP_PIN      3
#define X_DIR_PIN       5
#define Y_DIR_PIN       6
#define STEPPER_EN_PIN  8   // Aktif Düşük (LOW = Motorlar Enerjili)

#define SERVO_PWM_PIN   9   // MG996R (50Hz, 500us-2500us) - Harici LM2596 5V 3A
#define X_LIMIT_MIN_PIN 10  // INPUT_PULLUP (Basılınca LOW)
#define Y_LIMIT_MIN_PIN 11  // INPUT_PULLUP (Basılınca LOW)
#define ESTOP_BTN_PIN   12  // Acil Durum Durdurma (LOW = Acil Stop)

#define POT_SPEED_PIN   A0  // 10k Ohm Hız Potansiyometresi
#define JOY_X_PIN       A1  // Çift Eksen Joystick VRx
#define JOY_Y_PIN       A2  // Çift Eksen Joystick VRy
#define JOY_SW_PIN      13  // Joystick Buton (Gripper Aç/Kapat)
#define ACS712_PIN      A3  // 5A Hall-Effect Akım Sensörü (185mV/A)

// --- MEKANİK & SÜRÜCÜ PARAMETRELERİ ---
#define MICROSTEP_MODE  16      // 1, 2, 4, 8 veya 16 (MS1=H, MS2=H, MS3=H)
#define FULL_STEPS_REV  200.0f  // NEMA 17: 1.8 derece / adım
#define STEPS_PER_DEG   ((FULL_STEPS_REV * MICROSTEP_MODE) / 360.0f)

const float MAX_SPEED_DEG_S = 95.0f;
const float ACCEL_DEG_S2    = 240.0f;
const float A4988_RSENSE    = 0.10f;

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
Servo gripperServo;

struct AxisMotion {
  long currentSteps;
  long targetSteps;
  float velocitySps;
  unsigned long lastStepUs;
  uint8_t stepPin;
  uint8_t dirPin;
  uint8_t limitPin;
  float minDeg;
  float maxDeg;
};

AxisMotion axisX = { 0, 0, 0.0f, 0, X_STEP_PIN, X_DIR_PIN, X_LIMIT_MIN_PIN, 0.0f, 270.0f };
AxisMotion axisY = { 0, 0, 0.0f, 0, Y_STEP_PIN, Y_DIR_PIN, Y_LIMIT_MIN_PIN, 0.0f, 130.0f };

volatile bool eStopLatched = false;
int servoTargetDeg = 35;
bool manualJoystickMode = false;
unsigned long lastOledMs = 0;
String serialRxBuffer = "";

float readACS712Current() {
  int raw = analogRead(ACS712_PIN);
  float voltage = (raw / 1023.0f) * 5.0f;
  return fabs(voltage - 2.500f) / 0.185f;
}

void pulseStepPin(uint8_t pin) {
  digitalWrite(pin, HIGH);
  delayMicroseconds(3); // A4988 minimum pulse width >= 1us
  digitalWrite(pin, LOW);
}

void updateAxisTrapezoidal(AxisMotion &ax, float maxSpeedDeg, float accelDeg) {
  if (eStopLatched || digitalRead(ESTOP_BTN_PIN) == LOW) {
    digitalWrite(STEPPER_EN_PIN, HIGH);
    ax.velocitySps = 0.0f;
    return;
  }

  long error = ax.targetSteps - ax.currentSteps;
  if (error == 0) {
    ax.velocitySps = 0.0f;
    return;
  }

  int dir = (error > 0) ? 1 : -1;
  if (dir < 0 && digitalRead(ax.limitPin) == LOW) {
    ax.velocitySps = 0.0f;
    ax.targetSteps = ax.currentSteps;
    return;
  }

  digitalWrite(ax.dirPin, (dir > 0) ? HIGH : LOW);

  float maxSps = maxSpeedDeg * STEPS_PER_DEG;
  float accelSps2 = accelDeg * STEPS_PER_DEG;
  float stopDist = (ax.velocitySps * ax.velocitySps) / (2.0f * accelSps2);

  unsigned long nowUs = micros();
  float dt = (nowUs - ax.lastStepUs) / 1000000.0f;
  if (dt > 0.05f) dt = 0.001f;

  if (fabs((float)error) <= stopDist + 1.0f) {
    ax.velocitySps = max(40.0f, ax.velocitySps - accelSps2 * dt);
  } else {
    ax.velocitySps = min(maxSps, ax.velocitySps + accelSps2 * dt);
  }

  unsigned long intervalUs = (unsigned long)(1000000.0f / max(20.0f, ax.velocitySps));
  if ((nowUs - ax.lastStepUs) >= intervalUs) {
    ax.lastStepUs = nowUs;
    pulseStepPin(ax.stepPin);
    ax.currentSteps += dir;
  }
}

void runHomingSequence() {
  Serial.println(F("G28: Otomatik Sıfırlama (Homing) başlatıldı..."));
  digitalWrite(STEPPER_EN_PIN, LOW);

  digitalWrite(X_DIR_PIN, LOW);
  while (digitalRead(X_LIMIT_MIN_PIN) == HIGH && digitalRead(ESTOP_BTN_PIN) == HIGH) {
    pulseStepPin(X_STEP_PIN);
    delayMicroseconds(650);
  }
  axisX.currentSteps = 0;
  axisX.targetSteps = (long)(10.0f * STEPS_PER_DEG);

  digitalWrite(Y_DIR_PIN, LOW);
  while (digitalRead(Y_LIMIT_MIN_PIN) == HIGH && digitalRead(ESTOP_BTN_PIN) == HIGH) {
    pulseStepPin(Y_STEP_PIN);
    delayMicroseconds(750);
  }
  axisY.currentSteps = 0;
  axisY.targetSteps = (long)(12.0f * STEPS_PER_DEG);

  // Park noktası: X90 Y45
  axisX.targetSteps = (long)(90.0f * STEPS_PER_DEG);
  axisY.targetSteps = (long)(45.0f * STEPS_PER_DEG);
  Serial.println(F("ok G28 Tamamlandı. Park: X90 Y45"));
}

void parseGCodeLine(String line) {
  line.trim();
  line.toUpperCase();
  if (line.length() == 0) return;

  if (line.startsWith("G28")) {
    runHomingSequence();
    return;
  }

  if (line.startsWith("M114")) {
    Serial.print(F("X:"));
    Serial.print(axisX.currentSteps / STEPS_PER_DEG, 2);
    Serial.print(F(" Y:"));
    Serial.print(axisY.currentSteps / STEPS_PER_DEG, 2);
    Serial.print(F(" Z:"));
    Serial.print(servoTargetDeg);
    Serial.print(F(" I:"));
    Serial.println(readACS712Current(), 2);
    return;
  }

  if (line.startsWith("G0") || line.startsWith("G1")) {
    manualJoystickMode = false;
    int ix = line.indexOf('X');
    int iy = line.indexOf('Y');
    int iz = line.indexOf('Z');

    if (ix >= 0) {
      float xDeg = constrain(line.substring(ix + 1).toFloat(), axisX.minDeg, axisX.maxDeg);
      axisX.targetSteps = (long)(xDeg * STEPS_PER_DEG);
    }
    if (iy >= 0) {
      float yDeg = constrain(line.substring(iy + 1).toFloat(), axisY.minDeg, axisY.maxDeg);
      axisY.targetSteps = (long)(yDeg * STEPS_PER_DEG);
    }
    if (iz >= 0) {
      servoTargetDeg = constrain((int)line.substring(iz + 1).toFloat(), 0, 180);
      gripperServo.writeMicroseconds(map(servoTargetDeg, 0, 180, 500, 2500));
    }
    Serial.println(F("ok"));
  }
}

void updateOledScreen() {
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.println(F("ENES OZTURK LAB v1.0"));
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  oled.setCursor(0, 16);
  oled.print(F("X:"));
  oled.print(axisX.currentSteps / STEPS_PER_DEG, 1);
  oled.print(F("d  Y:"));
  oled.print(axisY.currentSteps / STEPS_PER_DEG, 1);
  oled.println(F("d"));

  oled.setCursor(0, 28);
  oled.print(F("SRV:"));
  oled.print(servoTargetDeg);
  oled.print(F("d  STP:"));
  oled.println(axisX.currentSteps);

  oled.setCursor(0, 40);
  oled.print(F("AKIM: "));
  oled.print(readACS712Current(), 2);
  oled.println(F(" A (ACS712)"));

  oled.setCursor(0, 54);
  oled.print(eStopLatched ? F("MOD: E-STOP AKTIF!") : F("MOD: CNC TRAPEZ"));
  oled.display();
}

void setup() {
  Serial.begin(115200);
  Serial.println(F("ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0"));

  pinMode(X_STEP_PIN, OUTPUT);
  pinMode(Y_STEP_PIN, OUTPUT);
  pinMode(X_DIR_PIN, OUTPUT);
  pinMode(Y_DIR_PIN, OUTPUT);
  pinMode(STEPPER_EN_PIN, OUTPUT);

  pinMode(X_LIMIT_MIN_PIN, INPUT_PULLUP);
  pinMode(Y_LIMIT_MIN_PIN, INPUT_PULLUP);
  pinMode(ESTOP_BTN_PIN, INPUT_PULLUP);
  pinMode(JOY_SW_PIN, INPUT_PULLUP);

  digitalWrite(STEPPER_EN_PIN, LOW); // Sürücüleri aktif et
  gripperServo.attach(SERVO_PWM_PIN, 500, 2500);
  gripperServo.writeMicroseconds(map(servoTargetDeg, 0, 180, 500, 2500));

  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  axisX.currentSteps = (long)(90.0f * STEPS_PER_DEG);
  axisX.targetSteps = axisX.currentSteps;
  axisY.currentSteps = (long)(45.0f * STEPS_PER_DEG);
  axisY.targetSteps = axisY.currentSteps;

  // Başlangıç test hareketi (Derle ve Yükle sonrası)
  parseGCodeLine("G0 X90 Y45 Z35");
}

void loop() {
  if (digitalRead(ESTOP_BTN_PIN) == LOW) {
    eStopLatched = true;
    digitalWrite(STEPPER_EN_PIN, HIGH);
  }

  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\\n' || c == '\\r') {
      parseGCodeLine(serialRxBuffer);
      serialRxBuffer = "";
    } else {
      serialRxBuffer += c;
    }
  }

  float potScale = 0.25f + (analogRead(POT_SPEED_PIN) / 1023.0f) * 1.25f;
  updateAxisTrapezoidal(axisX, MAX_SPEED_DEG_S * potScale, ACCEL_DEG_S2);
  updateAxisTrapezoidal(axisY, MAX_SPEED_DEG_S * potScale, ACCEL_DEG_S2);

  if (millis() - lastOledMs > 100) {
    lastOledMs = millis();
    updateOledScreen();
  }
}
`;

export const STEPPER_SOLVER_CPP = `// ============================================================================
// ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
// Dosya: StepperSolver.cpp (C++23 Referans Elektronik & Kinematik Çözücü)
// ============================================================================
#include <cmath>
#include <algorithm>
#include <cstdint>

namespace EnesRobotics {

struct A4988Driver {
    double vrefVolts = 0.80;
    double rSenseOhms = 0.10;
    uint8_t microstep = 16; // 1, 2, 4, 8, 16
    bool enableLow = true;
    bool capacitor100uF = true;
    double temperatureC = 36.0;
    bool thermalShutdown = false;
    bool overvoltageFault = false;

    [[nodiscard]] double computeIMax() const noexcept {
        return vrefVolts / (8.0 * rSenseOhms);
    }

    [[nodiscard]] double degPerStep() const noexcept {
        return 1.8 / static_cast<double>(microstep);
    }
};

struct StepperState {
    double angleDeg = 90.0;
    double targetDeg = 90.0;
    double velocityDegPerSec = 0.0;
    double maxSpeedDegPerSec = 95.0;
    double accelDegPerSec2 = 240.0;
    double stepFrequencyHz = 0.0;
    bool limitMinPressed = false;
};

inline void stepTrapezoidalNode(
    StepperState& axis,
    A4988Driver& drv,
    double psuVoltage,
    bool eStop,
    double dt
) noexcept {
    if (eStop || !drv.enableLow || drv.thermalShutdown || drv.overvoltageFault || psuVoltage < 8.0) {
        axis.velocityDegPerSec = 0.0;
        axis.stepFrequencyHz = 0.0;
        return;
    }

    const double err = axis.targetDeg - axis.angleDeg;
    const double dStep = drv.degPerStep();
    if (std::abs(err) <= dStep * 0.5 && std::abs(axis.velocityDegPerSec) < 5.0) {
        axis.angleDeg = axis.targetDeg;
        axis.velocityDegPerSec = 0.0;
        axis.stepFrequencyHz = 0.0;
        return;
    }

    const double dir = (err >= 0.0) ? 1.0 : -1.0;
    if (axis.limitMinPressed && dir < 0.0) {
        axis.velocityDegPerSec = 0.0;
        return;
    }

    const double stopDist = (axis.velocityDegPerSec * axis.velocityDegPerSec) / (2.0 * axis.accelDegPerSec2);
    if (std::abs(err) <= stopDist && (axis.velocityDegPerSec * dir > 0.0)) {
        axis.velocityDegPerSec -= dir * axis.accelDegPerSec2 * dt;
    } else {
        axis.velocityDegPerSec = std::clamp(
            axis.velocityDegPerSec + dir * axis.accelDegPerSec2 * dt,
            -axis.maxSpeedDegPerSec,
            axis.maxSpeedDegPerSec
        );
    }

    axis.angleDeg += axis.velocityDegPerSec * dt;
    axis.stepFrequencyHz = std::abs(axis.velocityDegPerSec) / dStep;

    if (!drv.capacitor100uF && axis.stepFrequencyHz > 140.0 && psuVoltage >= 12.0) {
        drv.overvoltageFault = true;
    }
}

} // namespace EnesRobotics
`;

export function generateTechnicalReport(state: LabSimulationState): string {
  const now = new Date().toISOString();
  return `================================================================================
ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
TEKNİK ŞEMA, ELEKTRONİK DÜĞÜM ANALİZİ VE PINOUT RAPORU
================================================================================
Rapor Tarihi      : ${now}
Baş Mimar & Sahip : Enes Öztürk
Hedef Donanım     : Arduino Mega 2560 Rev3 + CNC Shield v3 + 3x A4988 + MG996R

1. GÜÇ VE VOLTAJ REGÜLASYONU
--------------------------------------------------------------------------------
- Endüstriyel Güç Kaynağı (PSU) : ${state.telemetry.psuVoltage.toFixed(1)} V DC
- Mantık Hattı (VDD)            : ${state.telemetry.logicVoltage.toFixed(2)} V DC
- Servo Güç Seçimi              : ${state.servo.powerSource === 'external_lm2596' ? 'Harici LM2596 5V 3A (GÜVENLİ)' : 'Arduino 5V Pini (UYARI: AŞIRI AKIM RİSKİ)'}
- ACS712 5A Akım Ölçümü (A3)    : ${state.telemetry.acs712CurrentAmps.toFixed(2)} A (${state.telemetry.acs712VoltageV.toFixed(3)} V / ADC: ${state.telemetry.acs712AdcRaw})
- Toplam Sistem Gücü            : ${state.telemetry.totalPowerWatts.toFixed(1)} W

2. A4988 STEP SÜRÜCÜ ANALİZİ (I_max = Vref / (8 * R_sense), R_sense = 0.10 Ohm)
--------------------------------------------------------------------------------
[X Ekseni — Gövde Dönüşü]
  - Vref / Akım Limiti : ${state.drivers.X.vref.toFixed(2)} V -> I_max = ${state.drivers.X.iMax.toFixed(2)} A
  - Mikro-Adım (MS1..3): 1/${state.drivers.X.microstep} (MS1=${state.drivers.X.ms1 ? 'HIGH' : 'LOW'}, MS2=${state.drivers.X.ms2 ? 'HIGH' : 'LOW'}, MS3=${state.drivers.X.ms3 ? 'HIGH' : 'LOW'})
  - Sıcaklık / Durum   : ${state.drivers.X.temperatureC.toFixed(1)} °C | ${state.drivers.X.thermalShutdown ? 'TERMAL KORUMA' : state.drivers.X.overvoltageFault ? 'AŞIRI VOLTAJ ARIZASI' : 'NOMİNAL'}
  - 100µF 50V Kond.    : ${state.drivers.X.capacitorConnected ? 'BAĞLI (Korumalı)' : 'DEVRE DIŞI (Tehlikeli!)'}
  - Kaçırılan Adım     : ${state.drivers.X.missedSteps}

[Y Ekseni — Alt Kol Kaldırma]
  - Vref / Akım Limiti : ${state.drivers.Y.vref.toFixed(2)} V -> I_max = ${state.drivers.Y.iMax.toFixed(2)} A
  - Mikro-Adım (MS1..3): 1/${state.drivers.Y.microstep} (MS1=${state.drivers.Y.ms1 ? 'HIGH' : 'LOW'}, MS2=${state.drivers.Y.ms2 ? 'HIGH' : 'LOW'}, MS3=${state.drivers.Y.ms3 ? 'HIGH' : 'LOW'})
  - Sıcaklık / Durum   : ${state.drivers.Y.temperatureC.toFixed(1)} °C | ${state.drivers.Y.thermalShutdown ? 'TERMAL KORUMA' : state.drivers.Y.overvoltageFault ? 'AŞIRI VOLTAJ ARIZASI' : 'NOMİNAL'}
  - 100µF 50V Kond.    : ${state.drivers.Y.capacitorConnected ? 'BAĞLI (Korumalı)' : 'DEVRE DIŞI (Tehlikeli!)'}
  - Kaçırılan Adım     : ${state.drivers.Y.missedSteps}

3. GERÇEK ARDUINO MEGA 2560 PINOUT TABLOSU
--------------------------------------------------------------------------------
  Pin D2   -> X-A4988 STEP      | Pin D3   -> Y-A4988 STEP
  Pin D5   -> X-A4988 DIR       | Pin D6   -> Y-A4988 DIR
  Pin D8   -> ALL A4988 ENABLE (Aktif LOW)
  Pin D9   -> MG996R Servo PWM (50Hz, ${Math.round(state.servo.pwmPulseUs)} µs, Açı: ${state.servo.angleDeg.toFixed(0)}°)
  Pin D10  -> X-Min Limit Switch (INPUT_PULLUP: ${state.axes.X.limitMinTriggered ? 'LOW/BASILI' : 'HIGH/AÇIK'})
  Pin D11  -> Y-Min Limit Switch (INPUT_PULLUP: ${state.axes.Y.limitMinTriggered ? 'LOW/BASILI' : 'HIGH/AÇIK'})
  Pin D12  -> Acil Durum E-Stop (Kesme: ${state.eStopActive ? 'AKTİF' : 'NORMAL'})
  Pin D13  -> Joystick SW Butonu
  Pin D20  -> SSD1306 OLED I2C SDA
  Pin D21  -> SSD1306 OLED I2C SCL
  Pin A0   -> 10kΩ Hız Potansiyometresi (Raw: ${state.inputs.potentiometerRaw})
  Pin A1/A2-> Çift Eksen Analog Joystick (VRx / VRy)
  Pin A3   -> ACS712 5A Akım Sensörü

4. ANLIK KİNEMATİK KONUM
--------------------------------------------------------------------------------
  X (Gövde Dönüşü)  : ${state.axes.X.angleDeg.toFixed(2)}° (${state.axes.X.stepsCount} adım)
  Y (Alt Kol)       : ${state.axes.Y.angleDeg.toFixed(2)}° (${state.axes.Y.stepsCount} adım)
  Z (Gripper Servo) : ${state.servo.angleDeg.toFixed(0)}° (PWM: ${Math.round(state.servo.pwmPulseUs)} µs)

================================================================================
İmza: ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
================================================================================
`;
}
