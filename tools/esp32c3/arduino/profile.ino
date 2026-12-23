// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Link probe for the SDK subset. The probe itself stays out of the SDK.
#include <Arduino.h>

void setup() {
  pinMode(4, INPUT);
  pinMode(6, OUTPUT);
  ledcAttachChannel(7, 50, 14, 0);
}

void loop() {
  digitalWrite(6, digitalRead(4));
  ledcWrite(7, 900 + millis() % 600);
  delay(1);
}
