// board: board-esp32-devkit
// expected result: by hand (int has 32 bits, long long 64)
void setup() {
  Serial.begin(115200);
  Serial.println(sizeof(int)); Serial.println(sizeof(double)); Serial.println(sizeof(long)); Serial.println(sizeof(long long));
  int a = 300 * 200; Serial.println(a);
  int b = 2147483647; b++; Serial.println(b);
  uint64_t one = 1; Serial.println(one << 40); uint16_t w = 65535; w++; Serial.println(w);
  String s = ""; Serial.println(s.isEmpty());
#ifdef ESP32
  Serial.println("esp32");
#endif
  Serial.println("#END");
}
void loop() {}
