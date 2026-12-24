// what Serial.print writes for each type and format
void setup() {
  Serial.begin(9600);
  Serial.println(3.0); Serial.println(3.14159); Serial.println(3.14159, 4); Serial.println(2.5, 0); Serial.println(-0.5);
  Serial.println(255, HEX); Serial.println(255, OCT); Serial.println(5, BIN); Serial.println(255, DEC);
  Serial.println(5e9); Serial.println(1e9); Serial.println(sqrt(-1.0));
  Serial.println('a'); Serial.println((int)'a'); Serial.println("text"); Serial.println(true); Serial.println(HIGH);
  Serial.print(1); Serial.print("\t"); Serial.print(2); Serial.println();
  Serial.println(round(2.5)); Serial.println(round(-2.4)); Serial.println(word(0x12, 0x34)); Serial.println(highByte(0x1234)); Serial.println(lowByte(0x1234));
  Serial.write(65); Serial.println();
  char buf[24]; sprintf(buf, "%03d|%-4d|%x|%c|%s", 7, 5, 255, 'z', "ok"); Serial.println(buf);
  snprintf(buf, sizeof(buf), "%5d%%", 42); Serial.println(buf);
  Serial.println(F("flash")); Serial.println(abs(-5)); Serial.println(constrain(12, 0, 10)); Serial.println(map(512, 0, 1023, 0, 255));
  Serial.println(min(3, 4)); Serial.println(max(3, 4)); Serial.println(degrees(PI)); Serial.println(radians(180)); Serial.println(pow(2, 10));
  Serial.println("#END");
}
void loop() {}
