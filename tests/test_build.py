import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from zipfile import ZipFile
import build


class FeedTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.feed = root/"fixture.zip"
        self.html = root/"demo.html"
        self.day = date(2026,12,14)
        self.tables = {
            "agency":"agency_timezone\nAsia/Shanghai",
            "stops":"stop_id,stop_name\nA,相同\nB,相同\nC,</script><svg>\nD,终点",
            "routes":"route_id,route_short_name,route_type\nL,X,2\nBUS,Y,3",
            "calendar":"service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nM,1,0,0,0,0,0,0,20261201,20261231",
            "calendar_dates":"service_id,date,exception_type\nOLD,20261212,1\nONE,20261214,1",
            "trips":"trip_id,service_id,route_id\n1,M,L\n2,OLD,L\n3,ONE,L\n4,M,BUS",
            "stop_times":"""trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type
1,09:20:00,09:19:00,D,3,0,0
1,09:05:00,09:06:00,C,2,1,0
1,09:00:00,09:00:00,B,1,0,0
2,47:10:00,47:10:00,A,1,0,0
2,48:10:00,48:11:00,B,2,0,0
2,49:00:00,49:00:00,D,3,0,0
3,10:00:00,10:00:00,C,1,0,0
3,09:30:00,09:30:00,D,2,0,0
4,11:00:00,11:00:00,A,1,0,0
4,11:20:00,11:20:00,B,2,0,0"""}

    def compile(self):
        with ZipFile(self.feed,"w") as z:
            for name, data in self.tables.items():
                z.writestr(name+".txt",data.encode("utf-8-sig"))
        return build.compile_feed(self.feed,self.day,"Testing")

    def test_day_clipping_and_stop_flags(self):
        data = self.compile()
        self.assertEqual(data["stats"],dict(stations=3,trains=2,calls=5,overnight_instances=1,invalid_order=1))
        self.assertEqual(data["trains"][1][1][0],[0,660,660,3])
        self.assertEqual(data["trains"][0][1][1][-1],2)
        self.assertEqual(data["trains"][0][1][-1][1:3],[33600,33600])
        with self.assertRaisesRegex(ValueError,"credit"):
            build.compile_feed(self.feed,self.day)

    def test_removed_service(self):
        self.tables["calendar_dates"]+="\nM,20261214,2"
        self.assertEqual(self.compile()["stats"]["trains"],1)

    def test_invalid_frequency(self):
        self.tables["frequencies"]="trip_id"
        with self.assertRaisesRegex(ValueError,"Frequency"):
            self.compile()

    def test_escape_untrusted_station_names(self):
        data=self.compile()
        build.build(data,self.html)
        html=self.html.read_text(encoding="utf8")
        self.assertNotIn("</script><svg>",html)
        self.assertEqual(json.loads(html.split('type="application/json">')[1].split("</script>")[0]),data)

    def test_no_service(self):
        self.day=date(2026,11,1)
        with self.assertRaisesRegex(ValueError,"No fixed-time"):
            self.compile()
