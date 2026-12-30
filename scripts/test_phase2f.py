import sqlite3,tempfile,unittest,zipfile
from pathlib import Path
from phase2f import SCHEMA,parse,table_rows,export,plan
def archive(path,name,content):
    with zipfile.ZipFile(path,'w') as z:z.writestr(name,content)
    return path
class RecoveryTest(unittest.TestCase):
    def test_exact_joins_and_scope(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);db=sqlite3.connect(':memory:');db.executescript(SCHEMA)
            for pid,prov,ref in [('exporter:123','NIH','5R01AB123456-01'),('exporter:124','NIH','5R01AB123456-02'),('cordis:101','CORDIS','101')]:
                db.execute('insert into targets values(?,?,?,?,?,?,?,?,?)',(pid,prov,'Title','',ref,'2024','','','hash'))
            db.execute("insert into origins values('exporter:123','hash','https://reporter.nih.gov/exporter/projects/download/2024',null,null,null,null)")
            self.assertTrue(any(r[0]=='nih_abstract_2024' for r in plan(db,[])))
            p=archive(root/'a.zip','abstract.csv','APPLICATION_ID,ABSTRACT_TEXT\n123,Relevant text\n999,Unrelated text\n123,Second version\n')
            a=('a','NIH','nih_abstract','https://example.org')
            self.assertEqual(parse(db,a,p)['matched_projects'],1)
            self.assertEqual(db.execute('select count(*) from evidence').fetchone()[0],2)
            db.execute("insert into resources values('a','NIH','nih_abstract','https://example.org','hash',1,'date','official_download','terms','complete','')")
            p=archive(root/'b.zip','project.csv','APPLICATION_ID,CORE_PROJECT_NUM,FULL_PROJECT_NUM,PI_IDS,PI_NAMES,PROJECT_TERMS\n123,R01AB123456,5R01AB123456-01,120,Test Investigator,Term\n124,R01AB123456,wrong,130,Wrong Person,Wrong\n')
            parse(db,('b','NIH','nih_project',''),p)
            self.assertEqual(db.execute('select count(*) from grant_core').fetchone()[0],1)
            p=archive(root/'c.zip','project.csv','id;title;objective\n101;Title;Objective\n999;Title;Other')
            parse(db,('c','CORDIS','cordis_project',''),p)
            db.execute("insert into resources values('c','CORDIS','cordis_project','https://example.org','hash',1,null,'supplied_unverified','terms','complete','')")
            p=archive(root/'d.zip','link.csv','PMID,PROJECT_NUMBER\n12345,R01AB123456\n99999,Other')
            parse(db,('d','NIH','nih_links',''),p)
            self.assertEqual(db.execute('select project_id,publication_id,scope from publication_links').fetchall(),[('exporter:123','pmid:12345','grant_series_not_fiscal_year')])
            p=archive(root/'e.zip','pub.csv','PMID,PUB_TITLE\n12345,Publication title\n99999,Unrelated title')
            parse(db,('e','NIH','nih_publications',''),p)
            self.assertEqual(db.execute('select count(*) from publication_metadata').fetchone()[0],1)
            for rid in ('b','d','e'):
                db.execute('insert into resources values(?,?,?,?,?,?,?,?,?,?,?)',(rid,'NIH','test','https://example.org','hash',1,None,'supplied_unverified','terms','complete',''))
            report=export(db,root,{})
            self.assertEqual(report['by_provider']['NIH']['conflicting_official_text'],1)
            self.assertEqual(report['by_provider']['CORDIS']['new_official_text_unique'],0)
            self.assertEqual(report['by_provider']['CORDIS']['supplied_text'],1)
    def test_cordis_taxonomy_and_publications(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);db=sqlite3.connect(':memory:');db.executescript(SCHEMA)
            db.execute('insert into targets values(?,?,?,?,?,?,?,?,?)',('cordis:101','CORDIS','T','','101','2024','','','hash'))
            p=root/'tax.zip'
            with zipfile.ZipFile(p,'w') as z:
                z.writestr('euroSciVoc.csv','projectID;euroSciVocCode;euroSciVocPath;euroSciVocTitle\n101;/1/2;natural sciences/biology;biology\n102;/1;other;other')
                z.writestr('project.csv','id;objective;Human-validated\n101;Study;true')
            parse(db,('tax','CORDIS','cordis_taxonomy',''),p)
            self.assertEqual(db.execute("select count(*) from evidence where field='euroscivoc'").fetchone()[0],1)
            p=archive(root/'pub.zip','projectPublications.csv','id;projectID;doi;title\n5;101;10.1234/test;Paper\n6;999;10.1234/other;Other')
            parse(db,('pub','CORDIS','cordis_publications',''),p)
            self.assertEqual(db.execute('select project_id,publication_id,scope from publication_links').fetchall(),[('cordis:101','doi:10.1234/test','project_reported_output')])
    def test_reject_missing_schema(self):
        with tempfile.TemporaryDirectory() as td:
            p=archive(Path(td)/'bad.zip','file.csv','id,title\n1,title')
            with self.assertRaises(ValueError):list(table_rows(p,[('applicationid',),('abstracttext',)]))
if __name__=='__main__':unittest.main()
