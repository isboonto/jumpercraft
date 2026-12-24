// board: board-esp32-devkit
// expected result: by hand
#include <Preferences.h>
Preferences p; TaskHandle_t h = NULL; volatile int k = 0;
void task(void* pv) { for (;;) { k++; vTaskDelay(10 / portTICK_PERIOD_MS); } }
void setup() {
  Serial.begin(115200);
  xTaskCreatePinnedToCore(task, "t", 2048, NULL, 1, &h, 0);
  delay(105); Serial.println(k >= 9 && k <= 12); Serial.println(h != NULL);
  ledcAttach(4, 5000, 8); ledcWrite(4, 128); Serial.println(ledcRead(4));
  p.begin("a", false); p.putInt("n", p.getInt("n", 0) + 41); Serial.println(p.getInt("n", 0)); Serial.println(p.getInt("none", 7)); p.end();
  Serial.println("#END");
}
void loop() {}
