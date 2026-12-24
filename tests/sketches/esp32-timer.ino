// board: board-esp32-devkit
// expected result: by hand
hw_timer_t* timer = NULL; volatile int ticks = 0;
void IRAM_ATTR onTimer() { ticks++; }
void setup() {
  Serial.begin(115200);
  timer = timerBegin(1000000); timerAttachInterrupt(timer, &onTimer); timerAlarm(timer, 10000, true, 0);
  delay(1005); Serial.println(ticks >= 99 && ticks <= 101);
  analogReadResolution(12); Serial.println(analogRead(34) < 4096);
  Serial.println("#END");
}
void loop() {}
